#pragma once

#include "CoreMinimal.h"
#include "StaticMeshResources.h"
#include "StreetBirds.h"

/** One part of a tile: a mesh, ready for Unreal to draw, and whose each triangle is. Or a shape for other tiles to use. Or that shape, in many places. */
struct FPlaceMesh
{
	enum class ESolid : uint8 { Yes, Touch, No };   // Touch: a trace meets it, and whoever is walking goes through
	struct FOwner { int32 Who, First, Count; };
	TUniquePtr<FStaticMeshRenderData> Render;   // nothing, if this is a shape from another tile
	TArray<FOwner> Owners;   // in triangle order, over the whole mesh
	int32 Triangles = 0;
	ESolid Solid = ESolid::Yes;
	bool bUnseen = false;   // it's only there to be touched
	float Until = 0;        // cm away, and it's no longer drawn. 0: always drawn
	/** The shape this is, or the shape that stands in all of Copies, each with its own color. */
	FString Shape;
	TArray<FTransform> Copies;
	TArray<FLinearColor> Tints;

	/** Which of the tile's names this triangle belongs to, or INDEX_NONE. */
	int32 WhoseTriangle(int32 Triangle) const;
};

/** A 120 m square of the plan, as public/place/pack.js lays it out. */
struct FPlaceTile
{
	FString Key;
	FVector Middle = FVector::ZeroVector;
	TArray<FString> Who;
	TArray<FPlaceMesh> Meshes;
	TArray<FLifeParty> Life;   // whoever is about in it
	TArray<FBirdFlock> Flocks;

	/** Safe on any thread. On false, Why says what's wrong and nothing here can be used. */
	bool Read(TConstArrayView<uint8> Bytes, FString& Why);
};
