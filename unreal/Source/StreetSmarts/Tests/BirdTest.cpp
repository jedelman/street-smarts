#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "../StreetBirds.h"
#include "Stage.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace
{
	const TCHAR* Told(const FString& Text, FBirdFlock& Flock) { TSharedPtr<FJsonObject> Doc; return FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Doc) && Doc ? Flock.Read(*Doc) : TEXT("not even JSON"); }
	FString Two(const TCHAR* Does, const TCHAR* Places) { return FString::Printf(TEXT(R"({"kind":"Wren","does":"%s","seen":70,"start":3,"beat":50,"pace":7,"long":0.06,"dives":true,"who":["wren","wren, mate"],"places":%s})"), Does, Places); }
	const TCHAR* const Near = TEXT("[[[0,0,0.1,1],[1,0,0.1,2]],[[30,0,0.1,1],[31,0,0.1,2]],[[0,5,0.1,1],[1,5,0.1,2]]]");
	const TCHAR* const Trunks = TEXT("[[[0,0,2,1,1,0],[9,0,2,2,0,1]],[[30,0,2,1,-1,0],[39,0,2,2,0,-1]]]");
	const auto Always = [](const FVector&, const FVector&) { return true; };

	/** The fastest any of them goes and turns, a thirtieth of a second at a time. */
	struct FFastest { double Goes = 0, Turns = 0; int32 Flying = 0; };
	FFastest Watch(const FBirdFlock& Flock, double From, double To, double Every = 1 / 30.)
	{
		FFastest Out; for (int32 I = 0; I < Flock.Rests.Num(); ++I)
		{
			bool bFlying; FTransform Was = Flock.When(I, From, bFlying);
			for (double T = From + Every; T < To; T += Every) { const FTransform Now = Flock.When(I, T, bFlying); Out.Goes = FMath::Max(Out.Goes, FVector::Dist(Now.GetLocation(), Was.GetLocation()) / Every); Out.Turns = FMath::Max(Out.Turns, Now.GetRotation().AngularDistance(Was.GetRotation())); Out.Flying += bFlying; Was = Now; }
		}
		return Out;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FBirdsMind, "StreetSmarts.Birds.TheyFlyOffWhenYouComeClose", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FBirdsMind::RunTest(const FString&)
{
	for (const TCHAR* Does : { TEXT("perch"), TEXT("hop"), TEXT("run"), TEXT("walk"), TEXT("float"), TEXT("cling") })
	{
		FBirdFlock Flock; if (!TestNull(FString::Printf(TEXT("what's wrong with one that can %s"), Does), Told(Two(Does, FCString::Strcmp(Does, TEXT("cling")) ? Near : Trunks), Flock))) { continue; }
		const FFastest Rest = Watch(Flock, 0, 120); TestTrue(FString::Printf(TEXT("%s: nothing hurries that isn't flying (%.0f cm a second)"), Does, Rest.Goes), Rest.Goes < 260); TestEqual(TEXT("or flies"), Rest.Flying, 0);
		bool bFlying; double Strays = 0; for (double T = 0; T < 120; T += .1) { Strays = FMath::Max(Strays, FVector::Dist(Flock.When(0, T, bFlying).GetLocation(), Flock.Places[0][0].At)); }
		TestTrue(FString::Printf(TEXT("%s: it keeps to its place (%.0f cm)"), Does, Strays), Strays < 110); TestTrue(TEXT("and isn't a statue"), Strays > 5 || Watch(Flock, 0, 30).Turns > .1);

		const FVector You = Flock.Places[0][0].At + FVector(-300, 0, 60);
		TestFalse(TEXT("they don't mind you standing three meters off"), Flock.Mind(200, You, 0, Always)); TestFalse(TEXT("or walking by at ten"), Flock.Mind(200, You + FVector(-700, 0, 0), 140, Always));
		TestTrue(TEXT("they mind you walking up"), Flock.Mind(200, You, 140, Always)); TestFalse(TEXT("and are gone already if you ask again"), Flock.Mind(200.1, You, 140, Always));
		TestTrue(TEXT("away from you"), FVector::Dist(Flock.Places[Flock.Here][0].At, You) > 900);
		const FFastest Go = Watch(Flock, 199, 215); TestTrue(FString::Printf(TEXT("%s: they fly there, without a jump (%.0f cm a second, %.2f radians a frame)"), Does, Go.Goes, Go.Turns), Go.Flying > 60 && Go.Goes < Flock.Pace * 2.5 && Go.Turns < 1.2);
		TestTrue(TEXT("both of them"), Flock.IsSettled(215) && FVector::Dist(Flock.When(1, 215, bFlying).GetLocation(), Flock.Places[Flock.Here][1].At) < 110);
	}

	// With something in the way they go over it
	FBirdFlock Over; Told(Two(TEXT("perch"), Near), Over); Over.Mind(10, FVector(-100, 0, 60), 140, [](const FVector&, const FVector&) { return false; });
	double High = 0; bool bFlying; for (double T = 10; T < 25; T += .05) { High = FMath::Max(High, Over.When(0, T, bFlying).GetLocation().Z); } TestTrue(TEXT("over the roofs"), High > 1800);
	TMap<FString, TArray<FLifeFigure>> Drawn; Over.Draw(11.5, Drawn); TestTrue(TEXT("on the wing they're a different shape"), Drawn.Contains(TEXT("wren, flying")) && Drawn.Contains(TEXT("wren, mate, flying")) && !Drawn.Contains(TEXT("wren")));

	// One on a trunk has its feet to the bark and its head up
	FBirdFlock Up; Told(Two(TEXT("cling"), Trunks), Up); const FTransform One = Up.When(0, 1, bFlying); TestTrue(TEXT("its back is to the street"), One.GetRotation().RotateVector(FVector::UpVector).X > .9); TestTrue(TEXT("its bill is up"), One.GetRotation().RotateVector(FVector::RightVector).Z > .9);

	for (const FString& Bad : { FString(TEXT("{}")), Two(TEXT("sing"), Near), Two(TEXT("perch"), TEXT("[]")), Two(TEXT("perch"), TEXT("[[[0,0,0,0]]]")), Two(TEXT("perch"), TEXT("[[[0,0],[0,0]]]")), Two(TEXT("cling"), Near), Two(TEXT("perch"), Trunks) }) { FBirdFlock None; TestNotNull(TEXT("it says what's wrong"), Told(Bad, None)); }
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FBirdsGhent, "StreetSmarts.Birds.GhentHasBirdsWhereTheyBelong", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FBirdsGhent::RunTest(const FString&)
{
	FString Folder; if (!PlaceFolder(*this, Folder)) { return true; }
	FStage Stage(Folder); Stage.Place->News(); TestTrue(TEXT("it goes up"), Stage.Refresh() > 0);
	AStreetLife* Life = Stage.World->SpawnActor<AStreetLife>(); Life->Place = Stage.Place;

	// What's under the ones on the ground, what's behind the ones on a trunk, and what they'd fly through
	FCollisionQueryParams Ask; Ask.bTraceComplex = true; const auto IsClear = [&](const FVector& From, const FVector& To) { return !Stage.World->LineTraceTestByChannel(From, To, ECC_Pawn, Ask); };
	int32 All = 0, Flocks = 0, Shapeless = 0, Ground = 0, Afloat = 0, Trunk = 0, OffGround = 0, OffTrunk = 0, Through = 0, Flights = 0, Steps = 0, Over = 0; TSet<FString> Kinds;
	Stage.Place->EachFlock([&](FBirdFlock& Flock)
	{
		Life->Stand(Flock); ++Flocks; All += Flock.Rests.Num(); Kinds.Add(Flock.Kind); for (const FString& Shape : Flock.Rests) { Shapeless += !Stage.Place->Shape(Shape) || !Stage.Place->Shape(Shape + TEXT(", flying")); }
		for (const TArray<FBirdFlock::FSpot>& Place : Flock.Places) for (const FBirdFlock::FSpot& Spot : Place)
		{
			FHitResult Hit;
			if (Flock.Does == FBirdFlock::EHabit::Cling) { ++Trunk; OffTrunk += !Stage.World->LineTraceSingleByChannel(Hit, Spot.At + Spot.Out * 40, Spot.At - Spot.Out * 15, ECC_Pawn, Ask) || FVector::Dist(Hit.ImpactPoint, Spot.At) > 6; }
			else if (Flock.Does == FBirdFlock::EHabit::Float) { ++Afloat; }
			else if (Flock.Does != FBirdFlock::EHabit::Perch && Spot.At.Z < 100) {
				++Ground; const bool bHit = Stage.World->LineTraceSingleByChannel(Hit, Spot.At + FVector(0, 0, 60), Spot.At - FVector(0, 0, 60), ECC_Pawn, Ask);
				if (!bHit || FMath::Abs(Hit.ImpactPoint.Z - Spot.At.Z) > 4) { if (OffGround++ % 16 == 0) { AddInfo(FString::Printf(TEXT("off: a %s %.0f cm over %s at %.1f, %.1f, height %.2f"), *Flock.Kind, bHit ? Spot.At.Z - Hit.ImpactPoint.Z : 999, *Stage.Place->WhoseIsFirst(Spot.At + FVector(0, 0, 60), Spot.At - FVector(0, 0, 60), ECC_Pawn), Spot.At.X / 100, Spot.At.Y / 100, Spot.At.Z / 100)); } }
			}
		}
		// Walk up to it, and watch where it goes
		bool bFlying = false; if (!Flock.Mind(100, Flock.When(0, 100, bFlying).GetLocation() + FVector(200, 0, 0), 140, IsClear)) { return; }
		++Flights; Over += Flock.Over > 0; FVector Last = Flock.When(0, 100, bFlying).GetLocation();
		for (double T = 100.1; T < 130; T += .1) { const FVector Now = Flock.When(0, T, bFlying).GetLocation(); if (!bFlying) { break; } ++Steps; Through += Flock.Does != FBirdFlock::EHabit::Cling && T > 100.3 && !IsClear(Last + FVector(0, 0, 10), Now + FVector(0, 0, 10)); Last = Now; }
	});
	AddInfo(FString::Printf(TEXT("%d birds of %d kinds in %d flocks. On the ground %d, %d of them off it; on trunks %d, %d off; on the water %d. %d flew when walked up to, %d over the roofs; %d of %d steps of the way went through something"), All, Kinds.Num(), Flocks, Ground, OffGround, Trunk, OffTrunk, Afloat, Flights, Over, Through, Steps));
	TestTrue(TEXT("there are birds"), All > 400 && Kinds.Num() > 10); TestEqual(TEXT("without a shape"), Shapeless, 0); TestTrue(TEXT("their feet are on the ground"), OffGround * 50 < Ground); TestTrue(TEXT("or on the bark"), OffTrunk * 20 < Trunk);
	TestEqual(TEXT("every one of them flies"), Flights, Flocks); TestTrue(TEXT("and nearly never through a wall"), Through * 50 < Steps);

	// What it costs, everybody together, a picture. How long the drawing takes is up to the graphics card
	double Slowest = 0, Sum = 0; int32 Pictures = 0, Most = 0;
	for (const FTransform& View : Stage.Place->Views) for (int32 I = 0; I < 40; ++I) { const double Began = FPlatformTime::Seconds(); Life->Mind(200 + I / 30., View.GetLocation(), 140); Life->Show(200 + I / 30., View.GetLocation()); const double Took = (FPlatformTime::Seconds() - Began) * 1000; if (I) { Slowest = FMath::Max(Slowest, Took); Sum += Took; ++Pictures; } Most = FMath::Max(Most, Life->Showing()); }
	AddInfo(FString::Printf(TEXT("people and birds take %.2f ms a picture to work out, %.2f at most, with up to %d drawn"), Sum / Pictures, Slowest, Most)); TestTrue(TEXT("it's a small part of a picture"), Sum / Pictures < 3);
	Life->Show(0, FVector(1e7)); TestEqual(TEXT("none is drawn where nobody can see it"), Life->Showing(), 0);
	return true;
}
#endif
