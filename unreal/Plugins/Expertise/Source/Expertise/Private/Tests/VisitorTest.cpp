#include "Camera/CameraComponent.h"
#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Daylight.h"
#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/WorldSettings.h"
#include "InputCoreTypes.h"
#include "InputKeyEventArgs.h"
#include "Misc/AutomationTest.h"
#include "Visitor.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace
{
	/** An empty world that runs, with boxes to stand on. Gone when this goes. */
	struct FStage
	{
		UWorld* World;
		FStage()
		{
			World = UWorld::CreateWorld(EWorldType::Game, false);
			GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
			World->InitializeActorsForPlay(FURL());
			// World->BeginPlay() leaves the starting to a game mode. There's none here, so without this nothing ever ticks, and says nothing about it.
			World->GetWorldSettings()->NotifyBeginPlay();
			World->GetWorldSettings()->NotifyMatchStarted();
		}
		~FStage() { GEngine->DestroyWorldContext(World); World->DestroyWorld(false); }
		void Block(FVector Middle, FVector Size)
		{
			AActor* A = World->SpawnActor<AActor>();
			UBoxComponent* Box = NewObject<UBoxComponent>(A);
			Box->SetBoxExtent(Size / 2); Box->SetCollisionProfileName(TEXT("BlockAll")); Box->SetWorldLocation(Middle);
			A->SetRootComponent(Box); Box->RegisterComponent();
		}
		AVisitor* Someone(FVector Feet, float Eyes)
		{
			AVisitor* V = World->SpawnActorDeferred<AVisitor>(AVisitor::StaticClass(), FTransform(Feet + FVector(0, 0, Eyes / 2 + 10)));
			V->EyeHeight = Eyes;
			V->FinishSpawning(FTransform(Feet + FVector(0, 0, Eyes / 2 + 10)));
			V->GetCharacterMovement()->bRunPhysicsWithNoController = true;   // a controller with no player behind it isn't "local", and its body stands still
			V->GetCharacterMovement()->SetMovementMode(MOVE_Falling);
			return V;
		}
		void Run(float Seconds, TFunction<void()> Each = [] {})
		{
			for (float T = 0; T < Seconds; T += 1 / 60.f) { Each(); World->Tick(LEVELTICK_All, 1 / 60.f); ++GFrameCounter; }
		}
	};
	double EyesOf(AVisitor* V) { return V->FindComponentByClass<UCameraComponent>()->GetComponentLocation().Z; }
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FVisitorEyes, "Expertise.Visitor.SeesFromTheirOwnHeight", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FVisitorEyes::RunTest(const FString&)
{
	for (const float Eyes : { 160.f, 110.f })
	{
		FStage Stage; Stage.Block({ 0, 0, -10 }, { 2000, 2000, 20 });
		AVisitor* V = Stage.Someone({ 0, 0, 0 }, Eyes);
		Stage.Run(1.f);
		TestNearlyEqual(FString::Printf(TEXT("eyes %.0f cm above the floor"), Eyes), float(EyesOf(V)), Eyes, 3.f);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FVisitorWalks, "Expertise.Visitor.WalksStepsAndStopsAtWalls", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FVisitorWalks::RunTest(const FString&)
{
	FStage Stage; Stage.Block({ 0, 0, -10 }, { 2000, 2000, 20 });
	Stage.Block({ 270, 0, 9 }, { 240, 400, 18 });       // a step up, 18 cm, from 150 to the wall
	Stage.Block({ 400, 0, 100 }, { 20, 400, 200 });     // a wall with its face at 390
	AVisitor* V = Stage.Someone({ 0, 0, 0 }, 160.f);
	Stage.Run(.5f);
	Stage.Run(1.f, [V] { V->AddMovementInput(FVector::ForwardVector); });
	TestNearlyEqual(TEXT("a second's walk"), float(V->GetActorLocation().X), 103.f, 15.f);
	Stage.Run(4.f, [V] { V->AddMovementInput(FVector::ForwardVector); });
	TestNearlyEqual(TEXT("up the step"), float(EyesOf(V)), 178.f, 4.f);
	TestNearlyEqual(TEXT("and stopped by the wall"), float(V->GetActorLocation().X), 372.f, 3.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FVisitorKeys, "Expertise.Visitor.GoesWhereTheKeysSay", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FVisitorKeys::RunTest(const FString&)
{
	FStage Stage; Stage.Block({ 0, 0, -10 }, { 2000, 2000, 20 });
	AVisitor* V = Stage.Someone({ 0, 0, 0 }, 160.f);
	APlayerController* Hands = Stage.World->SpawnActor<APlayerController>();
	Hands->SetPlayer(NewObject<ULocalPlayer>(GEngine)); Hands->Possess(V);
	Stage.Run(.5f);
	const auto Press = [Hands](const FKey& Key, EInputEvent How) { Hands->InputKey(FInputKeyEventArgs(nullptr, FInputDeviceId::CreateFromInternalId(0), Key, How, 0)); };
	const FVector Ahead = FVector::ForwardVector, Right = FVector::RightVector;
	const TPair<FKey, FVector> Ways[] = { { EKeys::W, Ahead }, { EKeys::S, -Ahead }, { EKeys::D, Right }, { EKeys::A, -Right }, { EKeys::Up, Ahead }, { EKeys::Down, -Ahead }, { EKeys::Right, Right }, { EKeys::Left, -Right } };
	for (const auto& [Key, Way] : Ways)
	{
		const FVector From = V->GetActorLocation();
		Press(Key, IE_Pressed); Stage.Run(1.f); Press(Key, IE_Released); Stage.Run(.5f);
		const FVector Went = V->GetActorLocation() - From; const double Along = Went | Way;
		TestTrue(FString::Printf(TEXT("%s goes %.0f cm its own way, and %.0f any other"), *Key.ToString(), Along, (Went - Way * Along).Size2D()), Along > 90 && Along < 125 && (Went - Way * Along).Size2D() < 3);
		const FVector Let = V->GetActorLocation(); Stage.Run(.25f); TestTrue(FString::Printf(TEXT("and stops when %s is let go"), *Key.ToString()), FVector::Dist2D(Let, V->GetActorLocation()) < .5);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FVisitorDayKeys, "Expertise.Visitor.TurnsTheDayWithTheKeysTheyreGiven", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FVisitorDayKeys::RunTest(const FString&)
{
	for (const bool bOwn : { false, true })
	{
		FStage Stage; Stage.Block({ 0, 0, -10 }, { 2000, 2000, 20 });
		ADaylight* Day = Stage.World->SpawnActorDeferred<ADaylight>(ADaylight::StaticClass(), FTransform::Identity);
		Day->Hour = 12.f; Day->FinishSpawning(FTransform::Identity);
		AVisitor* V = Stage.Someone({ 0, 0, 0 }, 160.f);
		if (bOwn) { V->EarlierKey = EKeys::Comma; V->LaterKey = EKeys::Period; }   // the keys are bound when somebody takes the body over
		APlayerController* Hands = Stage.World->SpawnActor<APlayerController>();
		Hands->SetPlayer(NewObject<ULocalPlayer>(GEngine)); Hands->Possess(V);
		Stage.Run(.2f);
		const auto After = [&](const FKey& Key) { for (const EInputEvent How : { IE_Pressed, IE_Released }) { Hands->InputKey(FInputKeyEventArgs(nullptr, FInputDeviceId::CreateFromInternalId(0), Key, How, 0)); Stage.Run(.1f); } Stage.Run(3.f); return Day->Hour; };
		TestNearlyEqual(TEXT("E"), After(EKeys::E), bOwn ? 12.f : 12.25f, .01f); TestNearlyEqual(TEXT("Q"), After(EKeys::Q), 12.f, .01f);
		TestNearlyEqual(TEXT("full stop"), After(EKeys::Period), bOwn ? 12.25f : 12.f, .01f); TestNearlyEqual(TEXT("comma"), After(EKeys::Comma), 12.f, .01f);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FVisitorDay, "Expertise.Daylight.GlidesOverMidnight", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FVisitorDay::RunTest(const FString&)
{
	FStage Stage;
	ADaylight* Day = Stage.World->SpawnActorDeferred<ADaylight>(ADaylight::StaticClass(), FTransform::Identity);
	Day->Hour = 23.5f; Day->FinishSpawning(FTransform::Identity);
	Day->Nudge(1.f);
	bool bWentTheLongWay = false;
	Stage.Run(4.f, [Day, &bWentTheLongWay] { const float H = FMath::Fmod(Day->Hour + 24.f, 24.f); bWentTheLongWay |= H > 1.f && H < 23.f; });
	TestNearlyEqual(TEXT("half past eleven and an hour is half past midnight"), FMath::Fmod(Day->Hour + 24.f, 24.f), .5f, .02f);
	TestFalse(TEXT("without going back through the day"), bWentTheLongWay);
	return true;
}

#endif
