#include "StreetPlace.h"

#include "Async/ParallelFor.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "Materials/Material.h"
#include "HAL/FileManager.h"
#include "Misc/App.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "PhysicsEngine/BodySetup.h"
#include "PlaceGiven.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

DEFINE_LOG_CATEGORY_STATIC(LogPlace, Log, All);

AStreetPlace::AStreetPlace()
{
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Middle"));
	RootComponent->SetMobility(EComponentMobility::Static);
}

bool AStreetPlace::News()
{
	if (Folder.IsEmpty()) { return FPlaceGiven::Get().TakeList(List); }
	const FDateTime Now = IFileManager::Get().GetTimeStamp(*(Folder / TEXT("place.json")));
	if (Now == FDateTime::MinValue() || Now == Seen) { return false; }
	Seen = Now;
	return true;
}

int32 AStreetPlace::Refresh()
{
	Began = FPlatformTime::Seconds(); Picture = FApp::GetDeltaTime() * 1000;
	const bool bGiven = Folder.IsEmpty();
	FString Text = bGiven ? List : FString(); TSharedPtr<FJsonObject> Doc; const TArray<TSharedPtr<FJsonValue>>*Tiles, *Stops;
	if ((!bGiven && !FFileHelper::LoadFileToString(Text, *(Folder / TEXT("place.json")))) || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Doc) || !Doc || !Doc->TryGetArrayField(TEXT("tiles"), Tiles))
	{
		UE_LOG(LogPlace, Error, TEXT("No list of tiles in %s"), bGiven ? TEXT("what the page gave us") : *Folder);
		return -1;
	}
	if (Doc->TryGetArrayField(TEXT("views"), Stops))
	{
		Views.Reset();
		for (const TSharedPtr<FJsonValue>& Stop : *Stops)
		{
			const auto Point = [&](const TCHAR* Name) { const TArray<TSharedPtr<FJsonValue>>& N = Stop->AsObject()->GetArrayField(Name); return FVector(N[0]->AsNumber(), N[2]->AsNumber(), N[1]->AsNumber()) * 100; };
			const FVector At = Point(TEXT("at"));
			Views.Emplace(FRotator(0, (Point(TEXT("look")) - At).Rotation().Yaw, 0), At);
		}
	}

	struct FWork { FString Key, File, Why; FPlaceTile Tile; bool bGood = false; };
	TArray<FWork> Work; TSet<FString> Wanted;
	for (const TSharedPtr<FJsonValue>& Value : *Tiles)
	{
		FWork W; W.Key = Value->AsObject()->GetStringField(TEXT("key")); W.File = Value->AsObject()->GetStringField(TEXT("file"));
		Wanted.Add(W.Key);
		const TSharedPtr<FStanding>* Now = Standing.Find(W.Key);
		if (!Now || (*Now)->File != W.File) { Work.Add(MoveTemp(W)); }
	}
	ParallelFor(Work.Num(), [&](int32 I)
	{
		TArray<uint8> Bytes;
		const bool bHere = bGiven ? FPlaceGiven::Get().Take(Work[I].File, Bytes) : FFileHelper::LoadFileToArray(Bytes, *(Folder / Work[I].File));
		if (bHere) { Work[I].bGood = Work[I].Tile.Read(Bytes, Work[I].Why); } else { Work[I].Why = bGiven ? TEXT("the page never gave it") : TEXT("couldn't open it"); }
	});
	if (bGiven) { FPlaceGiven::Get().Clear(); }
	const double Read = FPlatformTime::Seconds();

	int32 Changed = 0;
	for (FWork& W : Work)
	{
		// A tile that won't read leaves the old one standing. A gap in the street would be worse than yesterday's street.
		if (!W.bGood) { UE_LOG(LogPlace, Error, TEXT("%s: %s"), *W.File, *W.Why); continue; }
		Raise(W.File, MoveTemp(W.Tile)); ++Changed;
	}
	for (auto It = Standing.CreateIterator(); It; ++It) { if (!Wanted.Contains(It.Key())) { Remove(It.Value()); It.RemoveCurrent(); ++Changed; } }

	Held = (FPlatformTime::Seconds() - Began) * 1000;
	Took = FString::Printf(TEXT("%d of %d tiles in %.0f ms: %.0f reading, %.0f standing them up"), Changed, Standing.Num(), Held,
		(Read - Began) * 1000, (FPlatformTime::Seconds() - Read) * 1000);
	UE_LOG(LogPlace, Log, TEXT("%s"), *Took);
	if (bGiven && Cooking == 0) { FPlaceGiven::Solid(Held, Picture); }   // nothing new to wait for
	return Changed;
}

void AStreetPlace::Raise(const FString& File, FPlaceTile&& Tile)
{
	const TSharedRef<FStanding> Now = MakeShared<FStanding>();
	Now->File = File; Now->Who = MoveTemp(Tile.Who); Now->Meshes = MoveTemp(Tile.Meshes);
	if (const TSharedPtr<FStanding> Old = Standing.FindRef(Tile.Key))
	{
		// Replaced again before it was solid? Then what it was replacing is still the one to keep.
		if (Old->Waiting > 0) { Now->Before = MoveTemp(Old->Before); Remove(Old); } else { Now->Before = Old; }
		if (Now->Before) { for (const TWeakObjectPtr<UStaticMeshComponent>& Part : Now->Before->Parts) { if (Part.IsValid()) { Part->SetVisibility(false); } } }
	}
	Standing.Add(Tile.Key, Now);
	Now->Waiting = Now->Meshes.Num(); Cooking += Now->Waiting;
	if (Now->Waiting == 0) { Remove(MoveTemp(Now->Before)); }
	for (int32 M = 0; M < Now->Meshes.Num(); ++M)
	{
		UStaticMesh* Mesh = NewObject<UStaticMesh>(this);   // owned by this actor: walls can only be made solid in a running game if the mesh can find its world
		Mesh->NeverStream = true;
		Mesh->bAllowCPUAccess = true;
		Mesh->bSupportRayTracing = false;
		UMaterialInterface* Plain = UMaterial::GetDefaultMaterial(MD_Surface);
		Mesh->GetStaticMaterials() = { FStaticMaterial(Solid ? Solid.Get() : Plain, TEXT("Solid")), FStaticMaterial(Holes ? Holes.Get() : Plain, TEXT("Holes")) };
		for (FStaticMaterial& Each : Mesh->GetStaticMaterials()) { Each.UVChannelData = FMeshUVChannelInfo(1.f); }   // how big a picture looks on it. There are no pictures, but it's asked for, and only the editor works it out by itself
		Mesh->SetRenderData(MoveTemp(Now->Meshes[M].Render));
		Mesh->InitResources();
		Mesh->CalculateExtendedBounds();
		Mesh->CreateBodySetup();
		// The triangles themselves are what's solid, so a bird can stand on a cornice and a touch knows whose wall it is.
		Mesh->GetBodySetup()->CollisionTraceFlag = CTF_UseComplexAsSimple;
		Mesh->GetBodySetup()->bDoubleSidedGeometry = true;

		const TArray<FTransform>& Copies = Now->Meshes[M].Copies;
		UStaticMeshComponent* Part = Copies.IsEmpty() ? NewObject<UStaticMeshComponent>(this) : NewObject<UInstancedStaticMeshComponent>(this);
		Part->ComponentTags.Add(*Tile.Key);
		Part->SetMobility(EComponentMobility::Static);
		Part->SetStaticMesh(Mesh);
		// Or registering it would stop everything to make it solid right now. By name, because the component goes back to its mesh's own setting if only the switch is off.
		Part->SetCollisionProfileName(TEXT("NoCollision"));
		Part->SetupAttachment(RootComponent);
		Part->SetRelativeLocation(Tile.Middle);
		if (UInstancedStaticMeshComponent* Many = Cast<UInstancedStaticMeshComponent>(Part))
		{
			Many->SetNumCustomDataFloats(3);
			Many->AddInstances(Copies, false);
			for (int32 I = 0; I < Copies.Num(); ++I) { const FLinearColor& Tint = Now->Meshes[M].Tints[I]; Many->SetCustomData(I, MakeArrayView(&Tint.R, 3)); }
		}
		Part->RegisterComponent();
		Now->Parts.Add(Part);
		Whose.Add(Part, { Now, M });
		Mesh->GetBodySetup()->CreatePhysicsMeshesAsync(FOnAsyncPhysicsCookFinished::CreateWeakLambda(this,
			[this, Tile = Now.ToWeakPtr(), Part = MakeWeakObjectPtr(Part)](bool) { GotSolid(Tile, Part); }));
	}
}

void AStreetPlace::GotSolid(TWeakPtr<FStanding> Tile, TWeakObjectPtr<UStaticMeshComponent> Part)
{
	if (--Cooking == 0)
	{
		UE_LOG(LogPlace, Log, TEXT("solid after %.0f ms"), (FPlatformTime::Seconds() - Began) * 1000);
		if (Folder.IsEmpty()) { FPlaceGiven::Solid(Held, Picture); }
	}
	const TSharedPtr<FStanding> Now = Tile.Pin();
	if (!Now || !Part.IsValid()) { return; }   // replaced while it was getting solid
	Part->SetCollisionProfileName(TEXT("BlockAll"));
	if (Part->ComponentTags[0].ToString().StartsWith(TEXT("trees_leaf"))) { Part->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore); Part->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore); }   // you can touch leaves and walk through them
	if (--Now->Waiting == 0) { Remove(MoveTemp(Now->Before)); }
}

void AStreetPlace::Remove(TSharedPtr<FStanding> Gone)
{
	if (!Gone) { return; }
	Remove(MoveTemp(Gone->Before));
	for (const TWeakObjectPtr<UStaticMeshComponent>& Part : Gone->Parts) { Whose.Remove(Part); if (Part.IsValid()) { Part->DestroyComponent(); } }
	Gone->Parts.Reset();
}

FString AStreetPlace::WhoseIs(const FHitResult& Hit) const
{
	const TPair<TSharedPtr<FStanding>, int32>* Where = Whose.Find(Hit.GetComponent());
	if (!Where) { return FString(); }
	const TSharedPtr<FStanding>& Tile = Where->Key;
	const FPlaceMesh& Mesh = Tile->Meshes[Where->Value];
	const int32 Who = Mesh.Copies.IsEmpty() ? Mesh.WhoseTriangle(Hit.FaceIndex) : Hit.Item;
	return Tile->Who.IsValidIndex(Who) ? Tile->Who[Who] : FString();
}
