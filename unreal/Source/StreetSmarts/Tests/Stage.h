#pragma once

#include "Async/TaskGraphInterfaces.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Misc/AutomationTest.h"
#include "Misc/CommandLine.h"
#include "../StreetPlace.h"

#if WITH_DEV_AUTOMATION_TESTS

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

inline bool PlaceFolder(FAutomationTestBase& Test, FString& Folder)
{
	if (FParse::Value(FCommandLine::Get(), TEXT("Place="), Folder)) { return true; }
	Test.AddWarning(TEXT("Not run. It needs -Place=FOLDER (tools/place.mjs) and -Truth=FILE (tools/truth.mjs)")); return false;
}
#endif
