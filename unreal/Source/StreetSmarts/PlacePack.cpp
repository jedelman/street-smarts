#include "PlacePack.h"

#include "Algo/BinarySearch.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

int32 FPlaceMesh::WhoseTriangle(int32 Triangle) const
{
	const int32 After = Algo::UpperBoundBy(Owners, Triangle, &FOwner::First);
	if (After == 0) { return INDEX_NONE; }
	const FOwner& Owner = Owners[After - 1];
	return Triangle < Owner.First + Owner.Count ? Owner.Who : INDEX_NONE;
}

namespace
{
	/** The numbers of one block, or nothing if the file is too short for them. Copied, because a file's bytes needn't be lined up for floats. */
	template <typename T> bool Take(TConstArrayView<uint8> Numbers, const FJsonObject& Head, const TCHAR* Name, int64 Count, TArray<T>& Out)
	{
		double At = -1;
		if (!Head.TryGetNumberField(Name, At) || At < 0 || Count < 0 || (int64)At + Count * (int64)sizeof(T) > Numbers.Num()) { return false; }
		Out.SetNumUninitialized(Count);
		FMemory::Memcpy(Out.GetData(), Numbers.GetData() + (int64)At, Count * sizeof(T));
		return true;
	}

	/** One mesh's worth of numbers, as one level of detail. Empty if it's all right, or what's wrong. */
	const TCHAR* Level(TConstArrayView<uint8> Numbers, const FJsonObject& Head, FStaticMeshLODResources& LOD, FPlaceMesh& Mesh, FBox& Box)
	{
		const int32 Vertices = Head.GetIntegerField(TEXT("vertices")), Corners = Head.GetIntegerField(TEXT("corners"));
		TArray<FVector3f> Place; TArray<FVector2f> UV; TArray<FColor> Paint; TArray<uint16> Index; TArray<int8> Way;
		if (!Take(Numbers, Head, TEXT("place"), Vertices, Place) || (Head.HasField(TEXT("uv")) && !Take(Numbers, Head, TEXT("uv"), Vertices, UV)) || !Take(Numbers, Head, TEXT("way"), Vertices * 4ll, Way)
			|| !Take(Numbers, Head, TEXT("paint"), Vertices, Paint) || !Take(Numbers, Head, TEXT("index"), Corners, Index)) { return TEXT("cut short"); }
		for (const uint16 I : Index) { if (I >= Vertices) { return TEXT("a triangle points outside its mesh"); } }

		LOD.VertexBuffers.PositionVertexBuffer.Init(Place);
		FStaticMeshVertexBuffer& Surface = LOD.VertexBuffers.StaticMeshVertexBuffer;
		Surface.SetUseFullPrecisionUVs(!UV.IsEmpty());   // metres from the middle of Ghent, so half precision would smear the bricks
		Surface.Init(Vertices, 1);
		for (int32 V = 0; V < Vertices; ++V)
		{
			const FVector3f Up = FVector3f(Way[V * 4], Way[V * 4 + 1], Way[V * 4 + 2]).GetSafeNormal(UE_SMALL_NUMBER, FVector3f::UpVector);
			const FVector3f Along = (FMath::Abs(Up.Z) > .9f ? FVector3f(1, 0, 0) - Up * Up.X : FVector3f(-Up.Y, Up.X, 0)).GetSafeNormal();
			Surface.SetVertexTangents(V, Along, FVector3f::CrossProduct(Up, Along), Up);
			Surface.SetVertexUV(V, 0, UV.IsEmpty() ? FVector2f::ZeroVector : UV[V]);
			Swap(Paint[V].R, Paint[V].B);   // the file says red first; Unreal keeps blue first
		}
		LOD.VertexBuffers.ColorVertexBuffer.InitFromColorArray(Paint);
		LOD.bHasColorVertexData = true;
		LOD.IndexBuffer.TrySetAllowCPUAccess(true);   // walls are made solid from these
		LOD.IndexBuffer.SetIndices(TArray<uint32>(Index), EIndexBufferStride::Force16Bit);

		int32 Covered = 0; Mesh.Owners.Reset(); Mesh.Triangles = Corners / 3;
		for (const TSharedPtr<FJsonValue>& S : Head.GetArrayField(TEXT("sections")))
		{
			const FJsonObject& From = *S->AsObject();
			FStaticMeshSection& Section = LOD.Sections.AddDefaulted_GetRef();
			const int32 First = From.GetIntegerField(TEXT("first"));
			Section.FirstIndex = First * 3; Section.NumTriangles = From.GetIntegerField(TEXT("triangles"));
			if (First != Covered || (int64)Section.FirstIndex + Section.NumTriangles * 3ll > Corners) { return TEXT("its parts don't add up"); }
			Covered += Section.NumTriangles;
			Section.MinVertexIndex = Vertices; Section.MaxVertexIndex = 0;
			for (uint32 I = Section.FirstIndex; I < Section.FirstIndex + Section.NumTriangles * 3; ++I) { Section.MinVertexIndex = FMath::Min<uint32>(Section.MinVertexIndex, Index[I]); Section.MaxVertexIndex = FMath::Max<uint32>(Section.MaxVertexIndex, Index[I]); }
			Section.MaterialIndex = From.GetIntegerField(TEXT("look"));
			Section.bEnableCollision = true; Section.bCastShadow = true;
			for (const TSharedPtr<FJsonValue>& O : From.GetArrayField(TEXT("owners")))
			{
				const TArray<TSharedPtr<FJsonValue>>& Row = O->AsArray();
				if (Row.Num() != 3) { return TEXT("an owner is missing something"); }
				Mesh.Owners.Add({ (int32)Row[0]->AsNumber(), First + (int32)Row[1]->AsNumber(), (int32)Row[2]->AsNumber() });
			}
		}
		if (Covered != Mesh.Triangles) { return TEXT("its parts don't add up"); }
		Box += FBox(TArray<FVector>(Place));
		return nullptr;
	}
}

bool FPlaceTile::Read(TConstArrayView<uint8> Bytes, FString& Why)
{
	const auto Fail = [&](const TCHAR* Reason) { Why = Reason; Meshes.Reset(); Life.Reset(); Flocks.Reset(); return false; };
	uint32 TextLength = 0;
	if (Bytes.Num() < 8 || FMemory::Memcmp(Bytes.GetData(), "PLCE", 4) != 0) { return Fail(TEXT("not a place file")); }
	FMemory::Memcpy(&TextLength, Bytes.GetData() + 4, 4);
	if ((int64)TextLength + 8 > Bytes.Num()) { return Fail(TEXT("cut short")); }

	const FUTF8ToTCHAR Text((const ANSICHAR*)Bytes.GetData() + 8, TextLength);
	TSharedPtr<FJsonObject> Doc;
	if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString::ConstructFromPtrSize(Text.Get(), Text.Length())), Doc) || !Doc) { return Fail(TEXT("its heading isn't JSON")); }
	int32 Version = 0;
	const TArray<TSharedPtr<FJsonValue>>*MiddleOf, *Heads;
	if (!Doc->TryGetNumberField(TEXT("version"), Version) || Version != 2) { return Fail(TEXT("made for another version")); }
	if (!Doc->TryGetArrayField(TEXT("middle"), MiddleOf) || MiddleOf->Num() != 2 || !Doc->TryGetArrayField(TEXT("meshes"), Heads)) { return Fail(TEXT("its heading is missing something")); }
	Key = Doc->GetStringField(TEXT("key"));
	Middle = FVector((*MiddleOf)[0]->AsNumber(), (*MiddleOf)[1]->AsNumber(), 0) * 100;
	Doc->TryGetStringArrayField(TEXT("who"), Who);

	if (const TArray<TSharedPtr<FJsonValue>>* Birds; Doc->TryGetArrayField(TEXT("flocks"), Birds))
	{
		Flocks.Reserve(Birds->Num());
		for (const TSharedPtr<FJsonValue>& Each : *Birds) { if (const TCHAR* Wrong = Flocks.AddDefaulted_GetRef().Read(*Each->AsObject())) { return Fail(Wrong); } }
	}
	if (const TArray<TSharedPtr<FJsonValue>>* Parties; Doc->TryGetArrayField(TEXT("life"), Parties))
	{
		Life.Reserve(Parties->Num());
		for (const TSharedPtr<FJsonValue>& Each : *Parties) { if (const TCHAR* Wrong = Life.AddDefaulted_GetRef().Read(*Each->AsObject())) { return Fail(Wrong); } }
	}

	const TConstArrayView<uint8> Numbers = Bytes.RightChop(8 + TextLength);
	Meshes.Reserve(Heads->Num());
	for (const TSharedPtr<FJsonValue>& Value : *Heads)
	{
		const FJsonObject& Head = *Value->AsObject();
		FPlaceMesh& Mesh = Meshes.AddDefaulted_GetRef();
		Head.TryGetStringField(TEXT("shape"), Mesh.Shape);
		if (int32 Standing = 0; Head.TryGetNumberField(TEXT("standing"), Standing))
		{
			TArray<float> C;
			if (!Take(Numbers, Head, TEXT("copies"), Standing * 13ll, C)) { return Fail(TEXT("cut short")); }
			Mesh.Solid = FPlaceMesh::ESolid::No;
			Mesh.Copies.Reserve(Standing); Mesh.Tints.Reserve(Standing);
			for (int32 I = 0; I < Standing; ++I)
			{
				const float* N = &C[I * 13];
				Mesh.Copies.Emplace(FQuat(N[3], N[4], N[5], N[6]).GetNormalized(), FVector(N[0], N[1], N[2]), FVector(N[7], N[8], N[9]));
				Mesh.Tints.Emplace(N[10], N[11], N[12]);
			}
			continue;
		}

		TArray<const FJsonObject*> Levels;   // finest first. Most meshes have just the one, and it's the heading itself
		if (const TArray<TSharedPtr<FJsonValue>>* Several; Head.TryGetArrayField(TEXT("levels"), Several)) { for (const TSharedPtr<FJsonValue>& One : *Several) { Levels.Add(One->AsObject().Get()); } } else { Levels.Add(&Head); }
		if (Levels.IsEmpty() || Levels.Num() > MAX_STATIC_MESH_LODS) { return Fail(TEXT("a shape with too many levels, or none")); }
		Mesh.Render = MakeUnique<FStaticMeshRenderData>();
		Mesh.Render->AllocateLODResources(Levels.Num());
		Mesh.Render->NumInlinedLODs = Levels.Num();   // all of them are here, and none comes later
		FBox Box(ForceInit);
		for (int32 L = Levels.Num() - 1; L >= 0; --L)   // the finest last, so it's the one whose owners are kept
		{
			if (const TCHAR* Wrong = Level(Numbers, *Levels[L], Mesh.Render->LODResources[L], Mesh, Box)) { return Fail(Wrong); }
			double Below = 1; Levels[L]->TryGetNumberField(TEXT("below"), Below);
			Mesh.Render->ScreenSize[L].Default = Below;
		}
		Mesh.Render->Bounds = FBoxSphereBounds(Box);
		FString How; Head.TryGetStringField(TEXT("solid"), How); Mesh.Solid = How == TEXT("touch") ? FPlaceMesh::ESolid::Touch : How == TEXT("no") || !Mesh.Shape.IsEmpty() ? FPlaceMesh::ESolid::No : FPlaceMesh::ESolid::Yes;
		Head.TryGetBoolField(TEXT("unseen"), Mesh.bUnseen);
		if (double Until = 0; Head.TryGetNumberField(TEXT("until"), Until)) { Mesh.Until = Until * 100; }
	}
	return true;
}
