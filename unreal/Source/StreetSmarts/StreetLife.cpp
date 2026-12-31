#include "StreetLife.h"

#include "Algo/BinarySearch.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "StreetPlace.h"

namespace
{
	constexpr double Stride = 5.2 / 100;      // radians of a step to a cm walked, for someone 1.7 m tall: the web walk's (public/sparrow/people.js)
	constexpr double Notice = 350, Neck = 1.1;   // cm away, and radians: near enough to turn a head to, and how far a head turns

	double Number(const FJsonObject& From, const TCHAR* Name, double Or = 0) { double N = Or; From.TryGetNumberField(Name, N); return N; }
	/** A list of [east, south, up], in metres, or a single one. */
	bool Spot(const TSharedPtr<FJsonValue>& Value, FVector& Out)
	{
		const TArray<TSharedPtr<FJsonValue>>* N; if (!Value || !Value->TryGetArray(N) || N->Num() != 3) { return false; }
		Out = FVector((*N)[0]->AsNumber(), (*N)[1]->AsNumber(), (*N)[2]->AsNumber()) * 100; return true;
	}
	/** Which way that is, in radians: 0 is south and a quarter turn is east, as the web walk counts. The shapes face south. */
	double Facing(const FVector& Way) { return FMath::Atan2(Way.X, Way.Y); }
}

const TCHAR* FLifeParty::Read(const FJsonObject& From)
{
	FString Does; const TArray<TSharedPtr<FJsonValue>>*Points, *People, *N;
	if (!From.TryGetStringField(TEXT("shape"), Shape) || !From.TryGetStringField(TEXT("does"), Does) || !From.TryGetArrayField(TEXT("who"), People) || People->IsEmpty()) { return TEXT("somebody is missing something"); }
	Start = Number(From, TEXT("start")); Seen = Number(From, TEXT("seen")) * 100; bWalks = Does == TEXT("walk");
	FBox Box(ForceInit);
	if (bWalks)
	{
		if (!From.TryGetArrayField(TEXT("way"), Points) || !From.TryGetArrayField(TEXT("rest"), N) || N->Num() != 2) { return TEXT("somebody has nowhere to walk"); }
		Pace = Number(From, TEXT("pace")) * 100; for (int32 I = 0; I < 2; ++I) { Rest[I] = (*N)[I]->AsNumber(); }
		for (const TSharedPtr<FJsonValue>& Each : *Points) { FVector P; if (!Spot(Each, P)) { return TEXT("somebody has nowhere to walk"); } Far.Add(Way.IsEmpty() ? 0 : Far.Last() + FVector::Dist2D(Way.Last(), P)); Sums.Add(Way.IsEmpty() ? FVector::ZeroVector : Sums.Last() + (Way.Last() + P) * (.5 * (Far.Last() - Far.Last(1)))); Way.Add(P); Box += P; }
		if (Way.Num() < 2 || Far.Last() <= 0 || Pace <= 0 || Rest[0] < 0 || Rest[1] < 0) { return TEXT("somebody has nowhere to walk"); }
	}
	else if (Does != TEXT("talk")) { return TEXT("somebody does what this game doesn't know how to"); }
	for (const TSharedPtr<FJsonValue>& Each : *People)
	{
		const FJsonObject& Told = *Each->AsObject(); FOne& One = Who.AddDefaulted_GetRef();
		One.Tall = Number(Told, TEXT("tall"), 1); One.Side = Number(Told, TEXT("side")) * 100; One.Behind = Number(Told, TEXT("behind")) * 100; One.Faces = Number(Told, TEXT("faces"));
		if (!Told.TryGetArrayField(TEXT("wears"), N) || N->Num() != 4) { return TEXT("somebody has nothing to wear"); }
		for (int32 I = 0; I < 4; ++I) { One.Wears[I] = (*N)[I]->AsNumber(); }
		if (!bWalks) { if (!Spot(Told.TryGetField(TEXT("at")), One.At)) { return TEXT("somebody has nowhere to stand"); } Box += One.At; }
	}
	for (const FOne& One : Who) { Train = FMath::Max(Train, One.Behind); Bend = FMath::Max(Bend, 50 + FMath::Abs(One.Side)); }
	if (bWalks && Far.Last() - Train <= 0) { return TEXT("somebody has nowhere to walk"); }
	Around = FSphere(Box.GetCenter(), Box.GetExtent().Size() + 200);
	return nullptr;
}

FVector FLifeParty::Along(double Distance) const
{
	Distance = FMath::Clamp(Distance, 0., Far.Last());
	const int32 I = FMath::Clamp(Algo::UpperBound(Far, Distance), 1, Far.Num() - 1);
	return FMath::Lerp(Way[I - 1], Way[I], (Distance - Far[I - 1]) / FMath::Max(Far[I] - Far[I - 1], 1e-6));
}

FVector FLifeParty::Summed(double Distance) const
{
	if (Distance <= 0) { return Way[0] * Distance; }
	if (Distance >= Far.Last()) { return Sums.Last() + Way.Last() * (Distance - Far.Last()); }
	const int32 I = FMath::Clamp(Algo::UpperBound(Far, Distance), 1, Far.Num() - 1);
	return Sums[I - 1] + (Way[I - 1] + Along(Distance)) * (.5 * (Distance - Far[I - 1]));
}

void FLifeParty::When(double Seconds, const FVector& Eye, TArray<FLifeFigure>& Out) const
{
	for (int32 K = 0; K < Who.Num(); ++K)
	{
		const FOne& One = Who[K]; FLifeFigure& Now = Out.AddDefaulted_GetRef();
		for (int32 I = 0; I < 4; ++I) { Now.Says[I] = One.Wears[I]; }
		FVector At = One.At; double Faces = One.Faces, Step = 0;
		if (bWalks)
		{
			// There, a rest, back, a rest. Whoever is behind on the way there is ahead on the way back, so nobody has to change places.
			const double Long = Far.Last() - Train, Leg = Long / Pace; double T = FMath::Fmod(Seconds + Start, 2 * Leg + Rest[0] + Rest[1]);
			const bool bBack = T >= Leg + Rest[1]; if (bBack) { T -= Leg + Rest[1]; }
			const double Walked = FMath::Min(T, Leg) * Pace, D = (bBack ? Long - Walked : Walked) + Train - One.Behind, Waits = Rest[bBack ? 0 : 1], Left = Leg + Waits - T;   // seconds until they set off again
			// The average of the way a little behind them and a little ahead, so a corner is a curve, and they face exactly where it goes. It's wide enough that whoever is on the inside doesn't walk backwards
			const FVector Ahead = Along(D + Bend) - Along(D - Bend); FVector There = (Summed(D + Bend) - Summed(D - Bend)) / (2 * Bend); There.Z = Along(D).Z;
			At = There + FVector(-Ahead.Y, Ahead.X, 0).GetSafeNormal() * -One.Side;
			// They turn round in the last second and a half of a rest, and always the same way about
			Faces = Facing(Ahead) + (bBack ? PI : 0) + (T > Leg ? PI * FMath::SmoothStep(0., 1., 1 - FMath::Min(Left, Waits) / FMath::Min(1.5, FMath::Max(Waits, .01))) : 0);
			Step = FMath::SmoothStep(0., 1., FMath::Min(T, Leg - T) / .35);
			Now.Says[FLifeFigure::Phase] = FMath::Fmod(Walked * Stride / One.Tall + K * 1.7, UE_DOUBLE_TWO_PI);   // each at their own step
		}
		else
		{
			// They take turns, four seconds each, and whoever's turn it is talks with their hands
			const double T = Seconds + Start, Turn = FMath::Fmod(T / 4, Who.Num()), Mine = Turn - K;
			Now.Says[FLifeFigure::Hands] = Mine >= 0 && Mine < 1 ? FMath::SmoothStep(0., .15, FMath::Min(Mine, 1 - Mine)) : 0;
			Now.Says[FLifeFigure::Phase] = FMath::Fmod(T + K * 1.7, 20 * UE_DOUBLE_PI);   // a whole number of every wave the hands and the sway are made of
		}
		// Whoever isn't going anywhere looks at you if you come close
		const FVector To = Eye - At; const double Near = To.Size2D();
		if (Step < 1 && Near < Notice && Near > 1) { Now.Says[FLifeFigure::Look] = FMath::Clamp(FMath::UnwindRadians(Facing(To) - Faces), -Neck, Neck) * (1 - Step) * FMath::SmoothStep(0., 1., (Notice - Near) / 100); }
		Now.Says[FLifeFigure::Step] = Step;
		Now.At = FTransform(FQuat(FVector::UpVector, -Faces), At, FVector(One.Tall));
	}
}

AStreetLife::AStreetLife()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Middle"));
}

void AStreetLife::Tick(float Seconds)
{
	Super::Tick(Seconds);
	FVector Eye; FRotator Way; const APlayerController* Someone = GetWorld()->GetFirstPlayerController();
	if (!Someone) { return; }
	Someone->GetPlayerViewPoint(Eye, Way);
	const double Speed = Seconds > 0 ? FVector::Dist(Eye, Stood) / Seconds : 0; Stood = Eye;
	Mind(GetWorld()->GetTimeSeconds(), Eye, Speed < 5000 ? Speed : 0);   // faster than that, you were put there
	Show(GetWorld()->GetTimeSeconds(), Eye);
}

int32 AStreetLife::Mind(double Seconds, const FVector& Eye, double Speed)
{
	int32 Went = 0; if (!Place) { return Went; }
	const auto IsClear = [&](const FVector& From, const FVector& To) { return !GetWorld()->LineTraceTestByChannel(From, To, ECC_Pawn); };
	Place->EachFlock([&](FBirdFlock& Flock) { Went += Flock.Mind(Seconds, Eye, Speed, IsClear); });
	return Went;
}

void AStreetLife::Show(double Seconds, const FVector& Eye)
{
	if (!Place) { return; }
	for (auto& Each : Figures) { Each.Value.Reset(); }
	Place->EachParty([&](const FLifeParty& Party) { if (FVector::Dist2D(Party.Around.Center, Eye) < Party.Around.W + Party.Seen) { Party.When(Seconds, Eye, Figures.FindOrAdd(Party.Shape)); } });
	const bool bSolid = Place->IsSolid();
	Place->EachFlock([&](FBirdFlock& Flock)
	{
		if (FVector::Dist2D(Flock.Around.Center, Eye) > Flock.Around.W + Flock.Seen) { return; }
		if (bSolid && !Flock.bStands) { Stand(Flock); }
		Flock.Draw(Seconds, Figures);
	});
	for (auto& Each : Figures)
	{
		UStaticMesh* Shape = Place->Shape(Each.Key); TObjectPtr<UInstancedStaticMeshComponent>& Part = Drawn.FindOrAdd(Each.Key);
		if (!Shape) { continue; }   // it comes before anyone who wears it, but a change can catch us between the two
		if (!Part)
		{
			Part = NewObject<UInstancedStaticMeshComponent>(this);
			Part->SetMobility(EComponentMobility::Movable); Part->SetCollisionProfileName(TEXT("NoCollision")); Part->SetCanEverAffectNavigation(false);
			Part->SetNumCustomDataFloats(FLifeFigure::Numbers); Part->SetupAttachment(RootComponent); Part->RegisterComponent();
		}
		if (Part->GetStaticMesh() != Shape) { Part->SetStaticMesh(Shape); }

		Moved.Reset(); Said.Reset();
		for (const FLifeFigure& One : Each.Value) { Moved.Add(One.At); Said.Append(One.Says, FLifeFigure::Numbers); }
		const int32 Had = Part->GetInstanceCount(), Now = Moved.Num();
		if (Now < Had) { TArray<int32> Gone; for (int32 I = Had - 1; I >= Now; --I) { Gone.Add(I); } Part->RemoveInstances(Gone, true); }   // from the end, so nobody else changes places
		else if (Now > Had) { Part->AddInstances(TArray<FTransform>(MakeArrayView(Moved).RightChop(Had)), false); }
		if (Now == 0) { continue; }
		Part->BatchUpdateInstancesTransforms(0, MakeArrayView(Moved), false, false, false);
		Part->SetCustomData(0, Now - 1, Said, false);   // it knows what has changed. Marking it would have the whole crowd made again, every frame
	}
}

void AStreetLife::Stand(FBirdFlock& Flock) const
{
	Flock.Stand([&](const FVector& At, double& Z) { FHitResult Hit; const bool bHit = GetWorld()->LineTraceSingleByChannel(Hit, At + FVector(0, 0, 100), At - FVector(0, 0, 60), ECC_Pawn); Z = Hit.ImpactPoint.Z; return bHit; });
}

int32 AStreetLife::Showing() const { int32 Many = 0; for (const auto& Each : Drawn) { Many += Each.Value ? Each.Value->GetInstanceCount() : 0; } return Many; }
