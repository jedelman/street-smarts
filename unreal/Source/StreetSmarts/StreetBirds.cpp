#include "StreetBirds.h"

#include "Dom/JsonObject.h"

namespace
{
	constexpr double After = .12, Swing = .18;    // seconds: how long each waits for the one before to go, and how long it takes to turn
	constexpr double Still = 250, Walking = 400, Running = 700, Away = 900;   // cm. How close you get before they go: a bird minds how you come as much as how near. And how far off they want to be after that
	constexpr double Roofs = 1900;                // cm: over four floors and a parapet, as in the web walk

	/** Between 0 and 1, by chance, but the same every time it's asked for the same thing. */
	double Chance(double A, double B) { return FMath::Frac(FMath::Abs(FMath::Sin(A * 12.9898 + B * 78.233) * 43758.5453)); }
	double Ease(double From, double To, double At) { return FMath::SmoothStep(From, To, At); }
	/** A way to face, and how far its bill dips, in the web walk's radians. Our up goes the other way round. */
	FQuat Posed(double Faces, double Dips) { return FQuat(FVector::UpVector, -Faces) * FQuat(FVector::ForwardVector, -Dips); }
	double Facing(const FVector& Way) { return FMath::Atan2(Way.X, Way.Y); }
	double Between(double A, double B, double U) { return A + FMath::UnwindRadians(B - A) * U; }
}

const TCHAR* FBirdFlock::Read(const FJsonObject& From)
{
	static const TMap<FString, EHabit> Habits = { { TEXT("perch"), EHabit::Perch }, { TEXT("cling"), EHabit::Cling }, { TEXT("hop"), EHabit::Hop }, { TEXT("run"), EHabit::Run }, { TEXT("walk"), EHabit::Walk }, { TEXT("float"), EHabit::Float } };
	FString Habit; const TArray<TSharedPtr<FJsonValue>>*Names, *All;
	if (!From.TryGetStringField(TEXT("kind"), Kind) || !From.TryGetStringField(TEXT("does"), Habit) || !From.TryGetArrayField(TEXT("who"), Names) || Names->IsEmpty() || !From.TryGetArrayField(TEXT("places"), All) || All->IsEmpty()) { return TEXT("a flock is missing something"); }
	const EHabit* Known = Habits.Find(Habit); if (!Known) { return TEXT("a bird does what this game doesn't know how to"); } Does = *Known;
	const auto Number = [&](const TCHAR* Name) { double N = 0; From.TryGetNumberField(Name, N); return N; };
	Seen = Number(TEXT("seen")) * 100; Start = Number(TEXT("start")); Beat = Number(TEXT("beat")); Pace = Number(TEXT("pace")) * 100; Long = Number(TEXT("long")) * 100; From.TryGetBoolField(TEXT("dives"), bDives);
	if (Pace <= 0) { return TEXT("a bird can't fly"); }
	for (const TSharedPtr<FJsonValue>& Name : *Names) { Rests.Add(Name->AsString()); Flies.Add(Rests.Last() + TEXT(", flying")); }
	FBox Box(ForceInit);
	for (const TSharedPtr<FJsonValue>& Each : *All)
	{
		TArray<FSpot>& Spots = Places.AddDefaulted_GetRef(); const TArray<TSharedPtr<FJsonValue>>*In, *N;
		if (!Each->TryGetArray(In) || In->Num() != Rests.Num()) { return TEXT("a flock hasn't room for all of it"); }
		for (const TSharedPtr<FJsonValue>& Spot : *In)
		{
			if (!Spot->TryGetArray(N) || (N->Num() != 4 && N->Num() != 6) || (N->Num() == 6) != (Does == EHabit::Cling)) { return TEXT("a bird has nowhere to be"); }
			const auto At = [&](int32 I) { return (*N)[I]->AsNumber(); };
			FSpot& Is = Spots.AddDefaulted_GetRef(); Is.At = FVector(At(0), At(1), At(2)) * 100; Is.Faces = At(3); if (N->Num() == 6) { Is.Out = FVector(At(4), At(5), 0).GetSafeNormal(); } Box += Is.At;
		}
	}
	Around = FSphere(Box.GetCenter(), Box.GetExtent().Size() + 200);
	return nullptr;
}

/** What it does where it sits: the web walk's habits (public/sparrow/birds.js), worked out from the clock. */
FTransform FBirdFlock::Resting(const FSpot& Spot, int32 One, double Seconds) const
{
	const double Own = Start + One * 3.7, T = Seconds + Own; FVector At = Spot.At; double Faces = Spot.Faces, Dips = 0;
	const auto Turn = [&](double Every, double& Within) { const double N = FMath::Floor(T / Every); Within = T - N * Every; return N; };
	double U;
	if (Does == EHabit::Perch)            // it looks about
	{
		const double N = Turn(2.3, U); const auto To = [&](double I) { return (Chance(I, Own) - .5) * 2.2; };
		Faces += FMath::Lerp(To(N - 1), To(N), Ease(0, Swing, U)); Dips = .08 * FMath::Sin(T * .9);
	}
	else if (Does == EHabit::Cling)       // it hitches up the trunk, stops, drums, and comes back down
	{
		const double N = FMath::Fmod(Turn(1.7, U), 10); const auto High = [](double I) { return 14 * (I < 5 ? I : 10 - I); };
		At.Z += FMath::Lerp(High(N), High(N + 1), Ease(0, .4, U)); Dips = .1 + (U > .6 && FMath::Sin(T * 1.3) > .2 ? .16 * FMath::Max(0., FMath::Sin(T * 34)) : 0);
		return FTransform(FRotationMatrix::MakeFromYZ(FVector::UpVector, Spot.Out).ToQuat() * FQuat(FVector::ForwardVector, -Dips), At);
	}
	else if (Does == EHabit::Float)       // they drift together, and now and then one dives, or tips up
	{
		const double Flock = Seconds + Start; At += 70 * FVector(FMath::Sin(Flock * .17), FMath::Sin(Flock * .13 + 1), 0); Faces = Facing(FVector(.17 * FMath::Cos(Flock * .17), .13 * FMath::Cos(Flock * .13 + 1), 0)) + (Chance(One, Start) - .5) * .7;
		const double N = Turn(9, U), Down = bDives ? 5 : 2.2; if (Chance(N, Own) < .5) { const double In = Ease(0, .5, U) * (1 - Ease(Down, Down + .5, U)); Dips = In * (bDives ? .9 : 1.35); At.Z += In * Long * (bDives ? -1.9 : .05); }
	}
	else                                  // it hops and scratches, runs and stops, or walks and pecks
	{
		const bool bHops = Does == EHabit::Hop, bRuns = Does == EHabit::Run; const double Every = bRuns ? 3 : 2.4, Goes = bHops ? .6 : bRuns ? .8 : 1.4, Wide = bHops ? 30 : bRuns ? 65 : 50, N = Turn(Every, U);
		const auto To = [&](double I) { const double A = Chance(I, Own) * UE_DOUBLE_TWO_PI; return FVector(FMath::Sin(A), FMath::Cos(A), 0) * Wide * FMath::Sqrt(Chance(I, Own + 1)); };
		const FVector A = To(N - 1), B = To(N); At += FMath::Lerp(A, B, FMath::Min(U / Goes, 1.)); Faces = Between(Facing(A - To(N - 2)), Facing(B - A), Ease(0, Swing, U));
		if (U < Goes) { At.Z += bHops ? 3 * FMath::Abs(FMath::Sin(U / Goes * 3 * UE_DOUBLE_PI)) : 0; }   // three hops, and it lands on the last
		else { Dips = Ease(0, .2, FMath::Min(U - Goes, Every - U)) * (bRuns ? .12 : .75 * FMath::Pow(FMath::Max(0., FMath::Sin(T * 5)), 4.)); }   // a robin stands and looks, and the rest peck
	}
	return FTransform(Posed(Faces, Dips), At);
}

double FBirdFlock::Takes(const FVector& From, const FVector& To) const { return FMath::Max(.8, FVector::Dist(From, To) / Pace + Over / 600); }

FTransform FBirdFlock::When(int32 One, double Seconds, bool& bFlying) const
{
	const double Off = Left + One * After; bFlying = false;
	if (Here == Was) { return Resting(Places[Here][One], One, Seconds); }
	if (Seconds <= Off) { return Resting(Places[Was][One], One, Seconds); }
	// It leaves from wherever it had got to, and comes down where it will be by then
	const FTransform From = Resting(Places[Was][One], One, Off); const double Long_ = Takes(From.GetLocation(), Places[Here][One].At), T = Seconds - Off;
	if (T >= Long_) { return Resting(Places[Here][One], One, Seconds); }
	bFlying = true;
	const FTransform To = Resting(Places[Here][One], One, Off + Long_); const double U = T / Long_, Up = FMath::Sin(UE_DOUBLE_PI * U);
	FVector At = FMath::Lerp(From.GetLocation(), To.GetLocation(), Ease(0, 1, U)); At.Z += Over > 0 ? FMath::Sqrt(Up) * Over : Up * FMath::Min(350., 60 + 90 * Long_);
	const FQuat Level = Posed(Facing(To.GetLocation() - From.GetLocation()), -.1 * FMath::Cos(UE_DOUBLE_PI * U));
	return FTransform(FQuat::Slerp(FQuat::Slerp(From.GetRotation(), Level, Ease(0, Swing, T)), To.GetRotation(), Ease(Long_ - Swing, Long_, T)), At);
}

void FBirdFlock::Draw(double Seconds, TMap<FString, TArray<FLifeFigure>>& Out) const
{
	for (int32 I = 0; I < Rests.Num(); ++I)
	{
		bool bFlying; FLifeFigure Now; Now.At = When(I, Seconds, bFlying);
		Now.Says[FLifeFigure::Phase] = bFlying ? FMath::Fmod(Seconds * Beat + I * 1.7, UE_DOUBLE_TWO_PI) : 0;
		Out.FindOrAdd(bFlying ? Flies[I] : Rests[I]).Add(Now);
	}
}

void FBirdFlock::Stand(TFunctionRef<bool(const FVector&, double&)> Height)
{
	bStands = true; if (Does == EHabit::Perch || Does == EHabit::Cling || Does == EHabit::Float) { return; }
	for (TArray<FSpot>& Place : Places) { for (FSpot& Spot : Place) { if (double Z; Spot.At.Z < 100 && Height(Spot.At, Z)) { Spot.At.Z = Z; } } }   // higher than that, it's in a tree
}

bool FBirdFlock::IsSettled(double Seconds) const
{
	bool bFlying = false; for (int32 I = 0; I < Rests.Num() && Here != Was; ++I) { When(I, Seconds, bFlying); if (bFlying || Seconds <= Left + I * After) { return false; } }
	return true;
}

bool FBirdFlock::Mind(double Seconds, const FVector& Eye, double Speed, TFunctionRef<bool(const FVector&, const FVector&)> IsClear)
{
	const double Near = Speed < 30 ? Still : Speed < 250 ? Walking : Running;
	if (Places.Num() < 2 || FVector::DistSquared(Around.Center, Eye) > FMath::Square(Around.W + Near) || !IsSettled(Seconds)) { return false; }
	bool bFlying, bMinds = false; for (int32 I = 0; I < Rests.Num() && !bMinds; ++I) { bMinds = FVector::DistSquared(When(I, Seconds, bFlying).GetLocation(), Eye) < Near * Near; }
	if (!bMinds) { return false; }
	// Somewhere well away from you, round the buildings if they can, or over the roofs if they can't
	const FVector From = Places[Here][0].At + FVector(0, 0, 30); int32 Best = INDEX_NONE; double Most = -1; bool bRound = false;
	for (int32 I = 0; I < Places.Num(); ++I)
	{
		if (I == Here) { continue; }
		const bool bClear = IsClear(From, Places[I][0].At + FVector(0, 0, 30)); const double Good = FMath::Min(FVector::Dist(Places[I][0].At, Eye), Away * 2) + (FVector::Dist(Places[I][0].At, Eye) > Away ? 1e5 : 0) + (bClear ? 1e4 : 0);
		if (Good > Most) { Most = Good; Best = I; bRound = bClear; }
	}
	Was = Here; Here = Best; Left = Seconds; Over = bRound ? 0 : FMath::Max(400., Roofs - FMath::Min(Places[Was][0].At.Z, Places[Here][0].At.Z));
	return true;
}
