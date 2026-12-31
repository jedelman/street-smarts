#include "Components/PrimitiveComponent.h"
#include "Async/Async.h"
#include "Async/TaskGraphInterfaces.h"
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/Engine.h"
#include "Engine/LocalPlayer.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/WorldSettings.h"
#include "HAL/FileManager.h"
#include "InputCoreTypes.h"
#include "InputKeyEventArgs.h"
#include "Misc/AutomationTest.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "StaticMeshResources.h"
#include "../PlaceGiven.h"
#include "../StreetPlace.h"
#include "../StreetVisitor.h"

#if WITH_DEV_AUTOMATION_TESTS

namespace
{
	/** An empty world that runs, with a place in it. */
	struct FStage
	{
		UWorld* World;
		AStreetPlace* Place;
		explicit FStage(const FString& Folder)
		{
			World = UWorld::CreateWorld(EWorldType::Game, false);
			GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
			World->bEnableTraceCollision = false;   // a made-up world makes everything solid on arrival, which a real game doesn't do and which hides how long it takes
			World->InitializeActorsForPlay(FURL());
			Place = World->SpawnActor<AStreetPlace>();
			Place->Folder = Folder;
		}
		~FStage() { GEngine->DestroyWorldContext(World); World->DestroyWorld(false); }
		/** Rebuild what changed, and wait for it to be solid. */
		int32 Refresh() const { const int32 Changed = Place->Refresh(); Settle(); return Changed; }
		void Settle() const { for (int32 I = 0; I < 60000 && !Place->IsSolid(); ++I) { FTaskGraphInterface::Get().ProcessThreadUntilIdle(ENamedThreads::GameThread); FPlatformProcess::Sleep(.001f); } }
		/** Only what the answer key knows about: buildings, or trees. What's in front of them is left out. */
		FHitResult Touch(FVector From, FVector To, bool bTrees = false, ECollisionChannel Who = ECC_Visibility) const
		{
			FCollisionQueryParams Ask; Ask.bReturnFaceIndex = true; Ask.bTraceComplex = true;
			Place->ForEachComponent<UStaticMeshComponent>(false, [&](UStaticMeshComponent* Part) { const FString Tag = Part->ComponentTags[0].ToString(); if (Tag.StartsWith(TEXT("trees")) != bTrees || Tag.StartsWith(TEXT("ground")) || Tag == TEXT("land")) { Ask.AddIgnoredComponent(Part); } });
			FHitResult Hit; World->LineTraceSingleByChannel(Hit, From, To, Who, Ask);
			return Hit;
		}
	};

	FVector Point(const TArray<TSharedPtr<FJsonValue>>& V) { return { V[0]->AsNumber(), V[1]->AsNumber(), V[2]->AsNumber() }; }

	/** A flat square roof, 10 m across, for a tile of one house. Height in cm. */
	TArray<uint8> Roof(const FString& Key, const FString& Who, float Height, int32 Corners = 6)
	{
		const FString Middle = Key == TEXT("0_0") ? TEXT("[60,60]") : TEXT("[180,60]");
		FString Text = FString::Printf(TEXT("{\"version\":2,\"key\":\"%s\",\"middle\":%s,\"who\":[\"%s\"],\"meshes\":[{\"vertices\":4,\"corners\":%d,\"sections\":[{\"look\":0,\"first\":0,\"triangles\":%d,\"owners\":[[0,0,%d]]}],\"place\":0,\"uv\":48,\"way\":80,\"paint\":96,\"index\":112}]}"),
			*Key, *Middle, *Who, Corners, Corners / 3, Corners / 3);
		while (Text.Len() % 4) { Text += TEXT(" "); }
		const FTCHARToUTF8 Plain(*Text);
		TArray<uint8> Out; Out.Append((const uint8*)"PLCE", 4);
		const auto Add = [&](const auto& Block) { Out.Append((const uint8*)&Block, sizeof(Block)); };
		const uint32 Length = Plain.Length(); Add(Length); Out.Append((const uint8*)Plain.Get(), Length);
		const float Place[] = { -500, -500, Height, 500, -500, Height, 500, 500, Height, -500, 500, Height }, UV[8] = {}; const int8 Way[] = { 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0 };
		const uint8 Paint[16] = {}; const uint16 Index[] = { 0, 2, 1, 0, 3, 2 };
		Add(Place); Add(UV); Add(Way); Add(Paint); Add(Index);
		return Out;
	}
	/** What the page does in a browser: writes a name and its bytes straight into the game's memory. */
	bool Hand(const FString& Name, TConstArrayView<uint8> Bytes)
	{
		const FTCHARToUTF8 Plain(*Name); uint8* At = FPlaceGiven::Get().Begin(Plain.Length(), Bytes.Num()); if (!At) { return false; }
		FMemory::Memcpy(At, Plain.Get(), Plain.Length()); FMemory::Memcpy(At + Plain.Length(), Bytes.GetData(), Bytes.Num());
		FPlaceGiven::Get().Give();
		return true;
	}
	void HandList(const TCHAR* Tiles)
	{
		const FTCHARToUTF8 Plain(*FString::Printf(TEXT("{\"version\":1,\"tiles\":[%s],\"views\":[{\"title\":\"A corner\",\"at\":[1,2,3],\"look\":[2,2,3]}]}"), Tiles));
		Hand(TEXT("place.json"), MakeArrayView((const uint8*)Plain.Get(), Plain.Length()));
	}
	void List(const FString& Folder, const TCHAR* Tiles) { FFileHelper::SaveStringToFile(FString::Printf(TEXT("{\"version\":1,\"tiles\":[%s]}"), Tiles), *(Folder / TEXT("place.json"))); }
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FPlaceChange, "StreetSmarts.Place.OnlyWhatChangedIsRebuilt", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FPlaceChange::RunTest(const FString&)
{
	const FString Folder = FPaths::ProjectSavedDir() / TEXT("PlaceTest");
	IFileManager::Get().DeleteDirectory(*Folder, false, true);
	FFileHelper::SaveArrayToFile(Roof(TEXT("0_0"), TEXT("house:a"), 300), *(Folder / TEXT("a1.place")));
	FFileHelper::SaveArrayToFile(Roof(TEXT("1_0"), TEXT("house:b"), 500), *(Folder / TEXT("b1.place")));
	List(Folder, TEXT("{\"key\":\"0_0\",\"file\":\"a1.place\"},{\"key\":\"1_0\",\"file\":\"b1.place\"}"));
	FStage Stage(Folder);
	const auto A = [&] { return Stage.Touch({ 6000, 6000, 5000 }, { 6000, 6000, -100 }); };
	const auto B = [&] { return Stage.Touch({ 18000, 6000, 5000 }, { 18000, 6000, -100 }); };

	TestEqual(TEXT("both tiles go up"), Stage.Refresh(), 2);
	TestEqual(TEXT("a's roof"), A().ImpactPoint.Z, 300., .1); TestEqual(TEXT("is a's"), Stage.Place->WhoseIs(A()), FString(TEXT("house:a")));
	TestEqual(TEXT("b's roof"), B().ImpactPoint.Z, 500., .1); TestEqual(TEXT("is b's"), Stage.Place->WhoseIs(B()), FString(TEXT("house:b")));
	const UPrimitiveComponent* Neighbor = B().GetComponent();
	TestEqual(TEXT("nothing changed, nothing rebuilt"), Stage.Refresh(), 0);

	FFileHelper::SaveArrayToFile(Roof(TEXT("0_0"), TEXT("house:a"), 700), *(Folder / TEXT("a2.place")));
	List(Folder, TEXT("{\"key\":\"0_0\",\"file\":\"a2.place\"},{\"key\":\"1_0\",\"file\":\"b1.place\"}"));
	TestEqual(TEXT("one house gets taller, one tile is rebuilt"), Stage.Place->Refresh(), 1);
	TestEqual(TEXT("the old roof holds you until the new one is solid"), A().ImpactPoint.Z, 300., .1);
	Stage.Settle();
	TestEqual(TEXT("and you stand on the new roof"), A().ImpactPoint.Z, 700., .1);
	TestTrue(TEXT("next door is the very same one"), B().GetComponent() == Neighbor);

	TArray<uint8> Torn = Roof(TEXT("0_0"), TEXT("house:a"), 900); Torn.SetNum(Torn.Num() - 8);
	FFileHelper::SaveArrayToFile(Torn, *(Folder / TEXT("a3.place")));
	List(Folder, TEXT("{\"key\":\"0_0\",\"file\":\"a3.place\"},{\"key\":\"1_0\",\"file\":\"b1.place\"}"));
	AddExpectedError(TEXT("cut short"), EAutomationExpectedErrorFlags::Contains, 1);
	TestEqual(TEXT("half a file changes nothing"), Stage.Refresh(), 0);
	TestEqual(TEXT("and the old roof is still there"), A().ImpactPoint.Z, 700., .1);

	List(Folder, TEXT("{\"key\":\"1_0\",\"file\":\"b1.place\"}"));
	TestEqual(TEXT("a leaves the plan"), Stage.Refresh(), 1);
	TestFalse(TEXT("and is gone"), A().bBlockingHit);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FPlaceGivenOverlap, "StreetSmarts.Place.APageCanBeHalfwayThroughTheNextChange", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FPlaceGivenOverlap::RunTest(const FString&)
{
	FStage Stage{ FString() }; AStreetPlace& Place = *Stage.Place;
	const auto Height = [&] { return Stage.Touch({ 6000, 6000, 5000 }, { 6000, 6000, -100 }).ImpactPoint.Z; };
	const FString Key(TEXT("0_0")), Who(TEXT("house:a"));
	TestFalse(TEXT("nothing given, nothing new"), Place.News());
	Hand(TEXT("a1.place"), Roof(Key, Who, 300));
	TestFalse(TEXT("a tile alone isn't news"), Place.News());
	HandList(TEXT("{\"key\":\"0_0\",\"file\":\"a1.place\"}"));
	TestTrue(TEXT("its list is"), Place.News()); TestFalse(TEXT("once"), Place.News());
	Hand(TEXT("a2.place"), Roof(Key, Who, 700));                    // the next change starts to arrive before this one's been read
	TestEqual(TEXT("the first goes up"), Stage.Refresh(), 1); TestEqual(TEXT("at its own height"), Height(), 300., .1);
	TestEqual(TEXT("with somewhere to stand"), Place.Views.Num(), 1); TestEqual(TEXT("which is where the plan says"), Place.Views[0].GetLocation(), FVector(100, 300, 200));
	HandList(TEXT("{\"key\":\"0_0\",\"file\":\"a2.place\"}"));
	TestTrue(TEXT("then the next"), Place.News()); TestEqual(TEXT("goes up"), Stage.Refresh(), 1); TestEqual(TEXT("and wasn't thrown away"), Height(), 700., .1);

	Hand(TEXT("a3.place"), Roof(Key, Who, 800)); HandList(TEXT("{\"key\":\"0_0\",\"file\":\"a3.place\"}"));
	Hand(TEXT("a4.place"), Roof(Key, Who, 900)); HandList(TEXT("{\"key\":\"0_0\",\"file\":\"a4.place\"}"));
	TestTrue(TEXT("two changes before we look"), Place.News()); TestEqual(TEXT("are one"), Stage.Refresh(), 1); TestEqual(TEXT("the newest"), Height(), 900., .1);
	TArray<uint8> Bytes; TestFalse(TEXT("and the one nobody saw isn't kept"), FPlaceGiven::Get().Take(TEXT("a3.place"), Bytes));

	HandList(TEXT("{\"key\":\"0_0\",\"file\":\"a5.place\"}"));
	AddExpectedError(TEXT("the page never gave it"), EAutomationExpectedErrorFlags::Contains, 1);
	TestTrue(TEXT("a list that names what never came"), Place.News()); TestEqual(TEXT("changes nothing"), Stage.Refresh(), 0); TestEqual(TEXT("and the roof stays"), Height(), 900., .1);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FStreetVisitorAsks, "StreetSmarts.Visitor.KnowsWhatTheyreLookingAt", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FStreetVisitorAsks::RunTest(const FString&)
{
	const FString A(TEXT("house:a")), B(TEXT("house:b")), Nothing;
	FStage Stage{ FString() }; Stage.World->GetWorldSettings()->NotifyBeginPlay(); Stage.World->GetWorldSettings()->NotifyMatchStarted();
	Hand(TEXT("asks-a.place"), Roof(TEXT("0_0"), A, 300)); Hand(TEXT("asks-b.place"), Roof(TEXT("1_0"), B, 300));
	HandList(TEXT("{\"key\":\"0_0\",\"file\":\"asks-a.place\"},{\"key\":\"1_0\",\"file\":\"asks-b.place\"}")); Stage.Place->News(); TestEqual(TEXT("two roofs"), Stage.Refresh(), 2);

	AStreetVisitor* V = Stage.World->SpawnActor<AStreetVisitor>(FVector(6000, 6000, 395), FRotator::ZeroRotator); V->Place = Stage.Place;
	APlayerController* Hands = Stage.World->SpawnActor<APlayerController>(); Hands->SetPlayer(NewObject<ULocalPlayer>(GEngine)); Hands->Possess(V);
	const auto Run = [&](float For) { for (float T = 0; T < For; T += 1 / 60.f) { Stage.World->Tick(LEVELTICK_All, 1 / 60.f); ++GFrameCounter; } };
	const auto Face = [&](float Down) { Hands->SetControlRotation(FRotator(-Down, 0, 0)); Run(.25f); };
	const auto Press = [&](const FKey& Key) { for (const EInputEvent How : { IE_Pressed, IE_Released }) { Hands->InputKey(FInputKeyEventArgs(nullptr, FInputDeviceId::CreateFromInternalId(0), Key, How, 0)); Run(.05f); } };
	Run(.5f);

	Face(80); TestEqual(TEXT("down at the roof"), V->LookingAt(), A); TestEqual(TEXT("which is what they're standing on"), V->StandingOn(), A);
	const float Low = FMath::RadiansToDegrees(FMath::Atan2(V->GetPawnViewLocation().Z - 300., 12000.));
	Face(Low); TestEqual(TEXT("120 m is too far to ask about"), V->LookingAt(), Nothing); Press(EKeys::E); TestEqual(TEXT("so there's nothing to touch"), V->Touched(), Nothing);
	V->Reach = 13000; Run(.25f); TestEqual(TEXT("unless they can"), V->LookingAt(), B); TestEqual(TEXT("looking isn't touching"), V->Touched(), Nothing);
	Press(EKeys::E); TestEqual(TEXT("E touches it"), V->Touched(), B); TestEqual(TEXT("from where they are"), V->StandingOn(), A);
	Face(80); TestEqual(TEXT("looking away isn't leaving"), V->Touched(), B); Press(EKeys::Gamepad_FaceButton_Bottom); TestEqual(TEXT("a pad's bottom button touches too"), V->Touched(), A);
	Hands->SetControlRotation(FRotator(80, 0, 0)); Press(EKeys::Q); TestEqual(TEXT("no other key does"), V->Touched(), A);
	V->SetActorLocation(FVector(18000, 6000, 395)); Run(.25f); TestEqual(TEXT("they've left"), V->Touched(), Nothing); TestEqual(TEXT("for the other roof"), V->StandingOn(), B);

	// The page lists the keys from a line in DefaultEngine.ini, and nothing else would notice if it went out of date
	FString Hint; TArray<FString> Lines; TMap<FString, FString> KeyFor; GConfig->GetString(TEXT("/Script/WasmTargetPlatform.WasmTargetSettings"), TEXT("KeyHint"), Hint, GEngineIni);
	Hint.ParseIntoArray(Lines, TEXT(";")); for (const FString& Line : Lines) { FString Key, Does; if (Line.Split(TEXT("="), &Key, &Does)) { KeyFor.Add(Does, Key); } }
	TestEqual(TEXT("the page's list says what touches"), KeyFor.FindRef(TEXT("Read about it")), EKeys::E.GetDisplayName().ToString());
	TestEqual(TEXT("and what turns the day"), KeyFor.FindRef(TEXT("Turn the day")), V->EarlierKey.GetDisplayName().ToString() + TEXT(" and ") + V->LaterKey.GetDisplayName().ToString().ToLower());
	return true;
}

namespace
{
	/** Touch the place where the answer key says, and see that it's there and whose it is. */
	bool TouchAll(FAutomationTestBase& Test, const FStage& Stage)
	{
		FString Truth, Text; TArray<TSharedPtr<FJsonValue>> Spots; FParse::Value(FCommandLine::Get(), TEXT("Truth="), Truth);
		if (!Test.TestTrue(TEXT("truth"), FFileHelper::LoadFileToString(Text, *Truth) && FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Spots) && Spots.Num() > 100)) { return false; }
		int32 Missed = 0, Off = 0, Wrong = 0, Trees = 0, Blocked = 0; double Worst = 0;
		for (const TSharedPtr<FJsonValue>& Value : Spots)
		{
			const FJsonObject& Spot = *Value->AsObject(); TArray<FString> Who; Spot.TryGetStringArrayField(TEXT("who"), Who);
			const FVector From = Point(Spot.GetArrayField(TEXT("from"))), To = Point(Spot.GetArrayField(TEXT("to")));
			const bool bTree = Spot.HasField(TEXT("tree")); const FHitResult Hit = Stage.Touch(From, To, bTree);
			const FString Line = From.ToString() + TEXT(" to ") + To.ToString() + TEXT(", wanted ") + FString::Join(Who, TEXT("/"));
			if (!Hit.bBlockingHit) { ++Missed; Test.AddInfo(TEXT("spot: ") + Line + TEXT(", nothing there")); continue; }
			const double By = FMath::Abs(Hit.Distance - Spot.GetNumberField(TEXT("far"))); Worst = FMath::Max(Worst, By);
			const bool bOff = By > 2, bWrong = !bOff && !Who.Contains(Stage.Place->WhoseIs(Hit));
			Off += bOff; Wrong += bWrong;
			// Whoever is walking goes through leaves, and meets nothing there but wood
			if (bTree) { ++Trees; Blocked += Stage.Touch(From, To, true, ECC_Pawn).GetComponent() == Hit.GetComponent(); }
			if (bOff || bWrong) { Test.AddInfo(FString::Printf(TEXT("spot: %s at %.2f, got '%s' at %.2f, triangle %d"), *Line, Spot.GetNumberField(TEXT("far")), *Stage.Place->WhoseIs(Hit), Hit.Distance, Hit.FaceIndex)); }
		}
		Test.AddInfo(FString::Printf(TEXT("%d spots: %d missed, %d more than 2 cm off, %d given to the wrong building or tree. Farthest off: %.2f cm. %d are leaves, and %d of those are in the way"), Spots.Num(), Missed, Off, Wrong, Worst, Trees, Blocked));
		Test.TestEqual(TEXT("missed"), Missed, 0); Test.TestEqual(TEXT("off"), Off, 0); Test.TestEqual(TEXT("wrong building or tree"), Wrong, 0);
		Test.TestTrue(TEXT("trees among them"), Trees > 100); Test.TestEqual(TEXT("leaves nobody could walk through"), Blocked, 0);
		return true;
	}
	bool PlaceFolder(FAutomationTestBase& Test, FString& Folder)
	{
		if (FParse::Value(FCommandLine::Get(), TEXT("Place="), Folder)) { return true; }
		Test.AddWarning(TEXT("Not run. It needs -Place=FOLDER (tools/place.mjs) and -Truth=FILE (tools/truth.mjs)")); return false;
	}
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FPlaceGhent, "StreetSmarts.Place.GhentStandsWhereThePlanSays", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FPlaceGhent::RunTest(const FString&)
{
	FString Folder; if (!PlaceFolder(*this, Folder)) { return true; }
	FStage Stage(Folder);
	TestTrue(TEXT("there's a place"), Stage.Place->News()); TestFalse(TEXT("and it's news once"), Stage.Place->News());
	TestTrue(TEXT("it goes up"), Stage.Refresh() > 0);
	AddInfo(Stage.Place->Took);

	// Leaves are one shape in many places, simpler the farther off it is, and wear their own material. The editor likes to put its own guesses over both.
	int32 Sprays = 0, Squares = 0, Unlike = 0, Plain = 0; const UStaticMesh* Shape = nullptr;
	Stage.Place->ForEachComponent<UHierarchicalInstancedStaticMeshComponent>(false, [&](UHierarchicalInstancedStaticMeshComponent* Leaves)
	{
		++Squares; Sprays += Leaves->GetInstanceCount(); Unlike += Shape && Shape != Leaves->GetStaticMesh(); Shape = Leaves->GetStaticMesh();
		Plain += Leaves->PerInstanceSMCustomData.Num() != Leaves->GetInstanceCount() * 3 || Leaves->PerInstanceSMCustomData[0] <= 0;
	});
	AddInfo(FString::Printf(TEXT("%d sprays of leaves in %d squares"), Sprays, Squares));
	TestTrue(TEXT("there are leaves"), Sprays > 100000); TestEqual(TEXT("all the same shape"), Unlike, 0); TestEqual(TEXT("each its own color"), Plain, 0);
	if (TestNotNull(TEXT("the shape"), Shape) && TestEqual(TEXT("it has three levels"), Shape->GetNumLODs(), 3))
	{
		const FStaticMeshRenderData& Render = *Shape->GetRenderData();
		TestTrue(TEXT("each takes over farther off"), Render.ScreenSize[0].Default >= 1 && Render.ScreenSize[1].Default < .3f && Render.ScreenSize[2].Default < Render.ScreenSize[1].Default / 2 && Render.ScreenSize[2].Default > 0);
		for (const FStaticMeshLODResources& LOD : Render.LODResources) { for (const FStaticMeshSection& Part : LOD.Sections) { TestEqual(TEXT("in the leaves' material"), Part.MaterialIndex, 2); } }
	}
	return TouchAll(*this, Stage);
}

// All of it but the browser: another thread hands Ghent over the way a page does, while the walk keeps looking.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FPlaceGivenGhent, "StreetSmarts.Place.GhentFromAPageStandsTheSame", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FPlaceGivenGhent::RunTest(const FString&)
{
	FString Folder; if (!PlaceFolder(*this, Folder)) { return true; }
	FStage Stage{ FString() };
	const TFuture<int32> Page = Async(EAsyncExecution::Thread, [Folder]
	{
		TArray<FString> Files; IFileManager::Get().FindFiles(Files, *(Folder / TEXT("*.place")), true, false); int32 Handed = 0;
		TArray<uint8> Bytes; for (const FString& File : Files) { Handed += FFileHelper::LoadFileToArray(Bytes, *(Folder / File)) && Hand(File, Bytes); }
		if (FFileHelper::LoadFileToArray(Bytes, *(Folder / TEXT("place.json")))) { Hand(TEXT("place.json"), Bytes); }
		return Handed;
	});
	const double Until = FPlatformTime::Seconds() + 60; bool bNews = false;
	while (!(bNews = Stage.Place->News()) && FPlatformTime::Seconds() < Until) { FPlatformProcess::Sleep(.001f); }
	if (!TestTrue(TEXT("the page's list came"), bNews)) { Page.Wait(); return false; }
	TestEqual(TEXT("every tile it handed over goes up"), Stage.Refresh(), Page.Get());
	AddInfo(Stage.Place->Took);
	TestTrue(TEXT("with the plan's places to stand"), Stage.Place->Views.Num() > 0);
	return TouchAll(*this, Stage);
}
#endif
