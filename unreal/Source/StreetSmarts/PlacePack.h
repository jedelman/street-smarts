#pragma once

#include "CoreMinimal.h"
#include "StaticMeshResources.h"

/** One mesh of a tile, ready for Unreal to draw, and whose each triangle is. */
struct FPlaceMesh
{
	struct FOwner { int32 Who, First, Count; };
	TUniquePtr<FStaticMeshRenderData> Render;
	TArray<FOwner> Owners;   // in triangle order, over the whole mesh
	int32 Triangles = 0;
	/** Where it stands, if it stands in many places (a tree), and each one's color. Then the whole of a copy belongs to the name with its number. */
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

	/** Safe on any thread. On false, Why says what's wrong and nothing here can be used. */
	bool Read(TConstArrayView<uint8> Bytes, FString& Why);
};
