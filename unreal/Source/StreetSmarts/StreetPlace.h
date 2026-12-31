#pragma once

#include "GameFramework/Actor.h"
#include "PlacePack.h"
#include "StreetPlace.generated.h"

class UStaticMeshComponent;

/** A place, built from its plan while the walk is running. When there's News(), Refresh() compares the list of tiles with what's standing and rebuilds only the ones that changed.
 *  A new tile is drawn at once and gets solid a moment later, on other threads. Until then the tile it replaces stays solid, unseen, so nobody falls through a roof. */
UCLASS()
class STREETSMARTS_API AStreetPlace : public AActor
{
	GENERATED_BODY()

public:
	AStreetPlace();

	/** Where tools/place.mjs put place.json and its tiles. With no folder, the place is whatever a page gives us (PlaceGiven.h). */
	UPROPERTY(EditAnywhere, Category = "Place") FString Folder;
	/** Walls, roofs, glass: everything solid. The paint's fourth number says what it's made of. */
	UPROPERTY(EditAnywhere, Category = "Place") TObjectPtr<UMaterialInterface> Solid;
	/** Railings: a picture with holes. */
	UPROPERTY(EditAnywhere, Category = "Place") TObjectPtr<UMaterialInterface> Holes;
	/** Leaves: they let light through, and move in the wind. */
	UPROPERTY(EditAnywhere, Category = "Place") TObjectPtr<UMaterialInterface> Leaves;
	/** People: they walk, turn their heads and talk with their hands (StreetLife.h). */
	UPROPERTY(EditAnywhere, Category = "Place") TObjectPtr<UMaterialInterface> Alive;

	/** True when there's a list we haven't seen. */
	bool News();
	/** How many tiles were rebuilt or taken away, or -1 if the list couldn't be read. */
	int32 Refresh();
	/** The plan's name for what a trace touched, such as "building:407". The trace has to ask for face indices. */
	FString WhoseIs(const FHitResult& Hit) const;
	/** Whose is the first thing between two points, or nothing if there's nothing there. Leaves count for ECC_Visibility and not for ECC_Pawn. */
	FString WhoseIsFirst(const FVector& From, const FVector& To, ECollisionChannel For, const AActor* Asking = nullptr) const;
	int32 TileCount() const { return Standing.Num(); }
	/** Whoever is about, a few at a time. */
	void EachParty(TFunctionRef<void(const FLifeParty&)> Do) const { for (const auto& Each : Standing) { for (const FLifeParty& Party : Each.Value->Life) { Do(Party); } } }
	/** One of the shapes that stand in many places, or nothing if no tile has brought it yet. */
	void EachFlock(TFunctionRef<void(FBirdFlock&)> Do) { for (auto& Each : Standing) { for (FBirdFlock& Flock : Each.Value->Flocks) { Do(Flock); } } }
	UStaticMesh* Shape(const FString& Name) const { return Shapes.FindRef(Name); }
	/** False while some new walls can still be walked through. */
	bool IsSolid() const { return Cooking == 0; }
	/** A line on how long the last Refresh took, and on what. */
	FString Took;
	/** The plan's own places to stand and look from, best first. */
	TArray<FTransform> Views;

private:
	struct FStanding
	{
		FString File;
		TArray<FString> Who;
		TArray<FPlaceMesh> Meshes;   // only the owners are left; Unreal has the rest
		TArray<FLifeParty> Life;
		TArray<FBirdFlock> Flocks;
		TArray<TWeakObjectPtr<UStaticMeshComponent>> Parts;
		int32 Waiting = 0;               // parts that will be solid and aren't yet
		TSharedPtr<FStanding> Before;    // what this replaces, kept until this is solid
	};
	TMap<FString, TSharedPtr<FStanding>> Standing;
	TMap<TWeakObjectPtr<const UPrimitiveComponent>, TPair<TSharedPtr<FStanding>, int32>> Whose;
	/** Shapes that stand in many places, by name. A tile brings each one, before any tile that uses it. */
	UPROPERTY() TMap<FString, TObjectPtr<UStaticMesh>> Shapes;
	int32 Cooking = 0;
	double Began = 0, Held = 0, Picture = 0;   // of the last list: when it came, how long the game stopped for it, and how long the picture before it took, both in milliseconds
	FString List;     // the newest one a page gave us
	FDateTime Seen;   // when the folder's was written

	void Raise(const FString& File, FPlaceTile&& Tile);
	UStaticMesh* Make(FPlaceMesh& From);
	void Remove(TSharedPtr<FStanding> Gone);
	void GotSolid(TWeakPtr<FStanding> Tile, TWeakObjectPtr<UStaticMeshComponent> Part, bool bTouch);
};
