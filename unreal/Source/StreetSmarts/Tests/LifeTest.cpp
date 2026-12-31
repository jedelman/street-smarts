#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "../StreetLife.h"
#include "Stage.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace
{
	const TCHAR* Said(const TCHAR* Text, FLifeParty& Party) { TSharedPtr<FJsonObject> Doc; return FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString(Text)), Doc) && Doc ? Party.Read(*Doc) : TEXT("not even JSON"); }
	FVector2D Faces(const FLifeFigure& One) { return FVector2D(One.At.GetRotation().RotateVector(FVector(0, 1, 0))); }   // the shapes face south

	/** Follow a party for a whole round and more, and count what nobody does: jump, spin round in an instant, walk one way and face another, or stand in each other. */
	struct FFollowed { int32 Jumps = 0, Spins = 0, Sideways = 0, Close = 0, Looked = 0; double Rested = 0, Walked = 0; };
	FFollowed Follow(const FLifeParty& Party, double Seconds, double Every = 1 / 30.)
	{
		FFollowed Out; TArray<FLifeFigure> Was, Now;
		for (double T = 0; T < Seconds; T += Every, Was = Now)
		{
			Now.Reset(); Party.When(T, FVector(1e7), Now); if (Was.IsEmpty()) { continue; }
			for (int32 I = 0; I < Now.Num(); ++I)
			{
				const FVector2D Moved = FVector2D(Now[I].At.GetLocation() - Was[I].At.GetLocation()); const float Step = FMath::Min(Now[I].Says[FLifeFigure::Step], Was[I].Says[FLifeFigure::Step]);
				Out.Jumps += Moved.Size() > (Party.Pace * 2.2 + 1) * Every;   // round a corner, whoever is on the outside hurries
				Out.Spins += (Faces(Now[I]) | Faces(Was[I])) < .94;            // 20 degrees in a thirtieth of a second
				Out.Sideways += Step > .99f && Moved.Size() > Party.Pace * Every * .5 && (Moved.GetSafeNormal() | Faces(Now[I])) < .6;
				(Step > 0 ? Out.Walked : Out.Rested) += Every / Now.Num(); Out.Looked += Now[I].Says[FLifeFigure::Look] != 0;
				for (int32 J = 0; J < I; ++J) { Out.Close += FVector::Dist2D(Now[I].At.GetLocation(), Now[J].At.GetLocation()) < 35; }
			}
		}
		return Out;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FLifeWalks, "StreetSmarts.Life.PeopleWalkThereAndBack", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FLifeWalks::RunTest(const FString&)
{
	// East for 20 m, then south for 10 up a step, two side by side and one behind
	FLifeParty Three; const TCHAR* Wrong = Said(TEXT(R"({"shape":"person","does":"walk","seen":160,"start":0,"pace":1.25,"rest":[4,6],"way":[[0,0,0],[20,0,0],[20,10,0.14]],
		"who":[{"tall":1,"side":-0.35,"wears":[1,2,3,4]},{"tall":0.7,"side":0.35,"wears":[1,2,3,4]},{"tall":1,"behind":0.95,"wears":[5,6,7,16777215]}]})"), Three);
	if (!TestNull(TEXT("what's wrong with them"), Wrong)) { return false; }
	TArray<FLifeFigure> Now; Three.When(4, FVector(1e7), Now);
	TestTrue(TEXT("four seconds out, the first is 5 m on from where the last began, on their own side"), FVector::Dist(Now[0].At.GetLocation(), FVector(595, -35 * -1, 0)) < 1 || FVector::Dist(Now[0].At.GetLocation(), FVector(595, 35, 0)) < 1);
	TestTrue(TEXT("facing east"), Faces(Now[0]).Equals(FVector2D(1, 0), .01)); TestEqual(TEXT("wearing what they were given"), Now[2].Says[3], 16777215.f); TestEqual(TEXT("in full stride"), Now[0].Says[FLifeFigure::Step], 1.f);

	const double Leg = (3000 - 95) / 125., Round = 2 * Leg + 10; const FFollowed How = Follow(Three, Round * 1.5);
	TestEqual(TEXT("jumps"), How.Jumps, 0); TestEqual(TEXT("spins"), How.Spins, 0); TestEqual(TEXT("walking sideways"), How.Sideways, 0); TestEqual(TEXT("standing in each other"), How.Close, 0); TestEqual(TEXT("heads turned to nobody"), How.Looked, 0);
	Now.Reset(); Three.When(Leg + 1, FVector(1e7), Now); const FVector End = Now[0].At.GetLocation();
	TestTrue(TEXT("they rest at the far end, up the step"), FVector::Dist2D(End, FVector(2000, 1000, 0)) < 60 && FMath::Abs(End.Z - 14) < 1); TestEqual(TEXT("standing still"), Now[0].Says[FLifeFigure::Step], 0.f);
	Now.Reset(); Three.When(Leg + 6 + 4, FVector(1e7), Now); TestTrue(TEXT("and come back"), Now[0].At.GetLocation().Y < 600 && Faces(Now[0]).Equals(FVector2D(0, -1), .01));
	Now.Reset(); Three.When(4 + Round * 1000, FVector(1e7), Now); TestTrue(TEXT("and are where they were, a thousand rounds on"), FMath::Abs(Now[0].At.GetLocation().X - 595) < 1);

	// Somebody resting looks at you when you come up to them, but not over their own shoulder
	Now.Reset(); Three.When(Leg + 1, End + FVector(150, 150, 160), Now); TestTrue(TEXT("a head turns"), FMath::Abs(Now[0].Says[FLifeFigure::Look]) > .5f && FMath::Abs(Now[0].Says[FLifeFigure::Look]) <= 1.1f);
	const float Turned = Now[0].Says[FLifeFigure::Look]; Now.Reset(); Three.When(Leg + 1, End + FVector(-150, 150, 160), Now); TestTrue(TEXT("to the side you're on"), Turned * Now[0].Says[FLifeFigure::Look] < 0);
	Now.Reset(); Three.When(4, FVector(700, 0, 160), Now); TestEqual(TEXT("whoever is walking minds where they're going"), Now[0].Says[FLifeFigure::Look], 0.f);

	FLifeParty Two; TestNull(TEXT("and two who talk"), Said(TEXT(R"({"shape":"person","does":"talk","seen":160,"start":3,"who":[{"tall":1,"at":[0,0,0],"faces":0,"wears":[1,2,3,4]},{"tall":1,"at":[0,1,0],"faces":3.14,"wears":[1,2,3,4]}]})"), Two));
	int32 Both = 0, Neither = 0, Many = 0; for (double T = 0; T < 60; T += .25, ++Many) { Now.Reset(); Two.When(T, FVector(1e7), Now); const bool A = Now[0].Says[FLifeFigure::Hands] > .01f, B = Now[1].Says[FLifeFigure::Hands] > .01f; Both += A && B; Neither += !A && !B; }
	TestEqual(TEXT("talking over each other"), Both, 0); TestTrue(TEXT("with hardly a pause"), Neither < Many / 10);

	FLifeParty None; for (const TCHAR* Bad : { TEXT("{}"), TEXT(R"({"shape":"person","does":"fly","who":[{"wears":[1,2,3,4]}]})"), TEXT(R"({"shape":"person","does":"talk","who":[{"wears":[1,2,3,4]}]})"), TEXT(R"({"shape":"person","does":"walk","pace":1,"rest":[1,1],"way":[[0,0,0]],"who":[{"wears":[1,2,3,4]}]})"),
		TEXT(R"({"shape":"person","does":"walk","pace":0,"rest":[1,1],"way":[[0,0,0],[9,0,0]],"who":[{"wears":[1,2,3,4]}]})"), TEXT(R"({"shape":"person","does":"walk","pace":1,"rest":[1,1],"way":[[0,0,0],[9,0,0]],"who":[{"wears":[1]}]})") }) { None = FLifeParty(); TestNotNull(Bad, Said(Bad, None)); }
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FLifeGhent, "StreetSmarts.Life.GhentHasPeopleOnItsSidewalks", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FLifeGhent::RunTest(const FString&)
{
	FString Folder; if (!PlaceFolder(*this, Folder)) { return true; }
	FStage Stage(Folder); Stage.Place->News(); TestTrue(TEXT("it goes up"), Stage.Refresh() > 0);
	AStreetLife* Life = Stage.World->SpawnActor<AStreetLife>(); Life->Place = Stage.Place;

	int32 All = 0, Parties = 0, Shapeless = 0; FFollowed Worst;
	Stage.Place->EachParty([&](const FLifeParty& Party)
	{
		All += Party.Who.Num(); Shapeless += Stage.Place->Shape(Party.Shape) == nullptr; if (Parties++ % 8) { return; }   // every eighth of them, for a whole round
		const FFollowed How = Follow(Party, Party.bWalks ? 2 * Party.Far.Last() / Party.Pace + Party.Rest[0] + Party.Rest[1] : 20, 1 / 15.); Worst.Jumps += How.Jumps; Worst.Spins += How.Spins; Worst.Sideways += How.Sideways; Worst.Close += How.Close;
	});
	AddInfo(FString::Printf(TEXT("%d people in %d parties. In a round of every eighth: %d jumps, %d spins, %d steps sideways, %d times in each other"), All, Parties, Worst.Jumps, Worst.Spins, Worst.Sideways, Worst.Close));
	TestTrue(TEXT("there are people"), All > 2000); TestEqual(TEXT("without a shape to wear"), Shapeless, 0); TestEqual(TEXT("jumps"), Worst.Jumps, 0); TestEqual(TEXT("standing in each other"), Worst.Close, 0);

	// Feet on the ground, wherever they've got to, and nobody inside anything solid
	FCollisionQueryParams Ask; Ask.bTraceComplex = true; int32 Feet = 0, Off = 0, Inside = 0, Drawn = 0; double Lowest = 0, Highest = 0;
	for (const FTransform& View : Stage.Place->Views) for (const double T : { 0., 47., 211. })
	{
		Life->Show(T, View.GetLocation()); Drawn += Life->Showing(); int32 Here = 0;
		Life->ForEachComponent<UInstancedStaticMeshComponent>(false, [&](UInstancedStaticMeshComponent* Part)
		{
			TestEqual(TEXT("each has what their material asks for"), Part->PerInstanceSMCustomData.Num(), Part->GetInstanceCount() * FLifeFigure::Numbers); Here += Part->GetInstanceCount();
			if (Part->GetStaticMesh() != Stage.Place->Shape(TEXT("person"))) { return; }   // birds sit where they like (BirdTest.cpp)
			for (int32 I = 0; I < Part->GetInstanceCount(); ++I)
			{
				FTransform At; Part->GetInstanceTransform(I, At, true); const FVector P = At.GetLocation(); FHitResult Hit; ++Feet;
				if (!Stage.World->LineTraceSingleByChannel(Hit, P + FVector(0, 0, 100), P - FVector(0, 0, 100), ECC_Pawn, Ask)) { ++Off; continue; }
				const double Up = P.Z - Hit.ImpactPoint.Z; Lowest = FMath::Min(Lowest, Up); Highest = FMath::Max(Highest, Up); Off += FMath::Abs(Up) > 10;
				if (FMath::Abs(Up) > 10 && Off % 16 == 1) { AddInfo(FString::Printf(TEXT("off: %.0f cm over %s at %.1f, %.1f, height %.2f"), Up, *Stage.Place->WhoseIsFirst(P + FVector(0, 0, 100), P - FVector(0, 0, 100), ECC_Pawn), P.X / 100, P.Y / 100, P.Z / 100)); }
				Inside += Stage.World->OverlapAnyTestByChannel(P + FVector(0, 0, 100), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeSphere(12), Ask);
			}
		});
		TestEqual(TEXT("as many as it says"), Life->Showing(), Here);
	}
	AddInfo(FString::Printf(TEXT("%d pairs of feet looked at: %d more than 10 cm off the ground (from %.0f cm in it to %.0f over it), %d people inside something"), Feet, Off, -Lowest, Highest, Inside));
	TestTrue(TEXT("there's somebody wherever the plan says to stand"), Drawn > 300); TestTrue(TEXT("nearly every foot is on the ground"), Off * 50 < Feet); TestTrue(TEXT("and nearly nobody is inside anything"), Inside * 50 < Feet);
	Life->Show(0, FVector(1e7)); TestEqual(TEXT("nobody is drawn where nobody can see them"), Life->Showing(), 0);
	return true;
}
#endif
