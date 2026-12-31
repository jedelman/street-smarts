#include "StreetGameMode.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SceneCaptureComponent2D.h"
#include "Daylight.h"
#include "Dom/JsonObject.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/SceneCapture2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "PlaceGiven.h"
#include "StreetLife.h"
#include "StreetPlace.h"
#include "StreetVisitor.h"
#include "UObject/ConstructorHelpers.h"
#include "UnrealClient.h"

DEFINE_LOG_CATEGORY_STATIC(LogWalk, Log, All);

AStreetGameMode::AStreetGameMode()
{
	PrimaryActorTick.bCanEverTick = true; DefaultPawnClass = AStreetVisitor::StaticClass();
	static ConstructorHelpers::FObjectFinderOptional<UMaterialInterface> Street(TEXT("/Game/MA_Street")), Rails(TEXT("/Game/MA_Rails")), Leaf(TEXT("/Game/MA_Leaf")), Moves(TEXT("/Game/MA_Alive"));
	Solid = Street.Get(); Holes = Rails.Get(); Leaves = Leaf.Get(); Alive = Moves.Get();
}

void AStreetGameMode::StartPlay()
{
	FString Folder; float Hour = 16.5f;
	if (!PLATFORM_WASM && !FParse::Value(FCommandLine::Get(), TEXT("Place="), Folder)) { Folder = FPaths::ProjectContentDir() / TEXT("Place"); }
	FParse::Value(FCommandLine::Get(), TEXT("Hour="), Hour);
	bWatch = FParse::Param(FCommandLine::Get(), TEXT("Watch"));

	Place = GetWorld()->SpawnActor<AStreetPlace>();
	Place->Folder = Folder; Place->Solid = Solid; Place->Holes = Holes; Place->Leaves = Leaves; Place->Alive = Alive;
	Life = GetWorld()->SpawnActor<AStreetLife>(); Life->Place = Place;
	if (Folder.IsEmpty()) { bWatch = true; FPlaceGiven::Open(); }
	else if (Place->News()) { Place->Refresh(); }
	else { UE_LOG(LogWalk, Error, TEXT("There's no place in %s. tools/place.mjs makes one"), *Folder); }

	// Norfolk, Virginia. X is east here, a quarter turn from north.
	Day = GetWorld()->SpawnActor<ADaylight>();
	Day->Latitude = 36.86f; Day->Longitude = -76.3f; Day->HoursFromUTC = -4; Day->FacingOfX = 90; Day->Month = 8; Day->Day = 15; Day->Hour = Hour;
	Day->GoToHour(Hour); Day->Apply();
	UExponentialHeightFogComponent* Haze = GetWorld()->SpawnActor<AExponentialHeightFog>()->GetComponent();
	Haze->SetFogDensity(.006f); Haze->SetFogHeightFalloff(.05f);

	if (FString List; FParse::Value(FCommandLine::Get(), TEXT("Pictures="), List)) { ReadPictures(List); }
	Super::StartPlay();
}

bool AStreetGameMode::PlayerCanRestart_Implementation(APlayerController* Player) { return bLetIn && Super::PlayerCanRestart_Implementation(Player); }
void AStreetGameMode::RestartPlayer(AController* Player)
{
	if (!bLetIn) { return; }
	RestartPlayerAtTransform(Player, Start);
	if (AStreetVisitor* Someone = Cast<AStreetVisitor>(Player->GetPawn())) { Someone->Place = Place; }
}

void AStreetGameMode::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!bLetIn && Place && Place->TileCount() > 0 && Place->IsSolid())
	{
		bLetIn = true;
		Start = Place->Views.Num() ? Place->Views[0] : FTransform(FVector(0, 0, 200));
		if (FString At, X, Y; FParse::Value(FCommandLine::Get(), TEXT("At="), At, false) && At.Split(TEXT(","), &X, &Y))
		{
			float Facing = 0; FParse::Value(FCommandLine::Get(), TEXT("Facing="), Facing);
			Start = FTransform(FRotator(0, Facing, 0), FVector(FCString::Atof(*X), FCString::Atof(*Y), 2) * 100);
		}
		// Feet on whatever is under the starting spot
		FHitResult Ground;
		if (GetWorld()->LineTraceSingleByChannel(Ground, Start.GetLocation() + FVector(0, 0, 50), Start.GetLocation() - FVector(0, 0, 1000), ECC_Pawn)) { Start.SetLocation(Ground.ImpactPoint + FVector(0, 0, 90)); }
		for (FConstPlayerControllerIterator It = GetWorld()->GetPlayerControllerIterator(); It; ++It) { RestartPlayer(It->Get()); }
		UE_LOG(LogWalk, Log, TEXT("someone is standing in it, %.2f s after the program started"), FPlatformTime::Seconds() - GStartTime);
	}
	if (bLetIn && Pictures.Num()) { NextPicture(); }
	// A page hands a place over in steps and waits for each, and asking costs nothing. Asking a folder does.
	if (bWatch && (Place->Folder.IsEmpty() || (SinceLook += Seconds) > .25f)) { SinceLook = 0; if (Place->News()) { Place->Refresh(); } }
}

void AStreetGameMode::ReadPictures(const FString& File)
{
	FString Text; TArray<TSharedPtr<FJsonValue>> List;
	if (!FFileHelper::LoadFileToString(Text, *File) || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), List)) { UE_LOG(LogWalk, Error, TEXT("No pictures in %s"), *File); return; }
	for (const TSharedPtr<FJsonValue>& Value : List)
	{
		const TSharedPtr<FJsonObject> One = Value->AsObject(); FPicture& Now = Pictures.AddDefaulted_GetRef();
		const auto Point = [&](const TCHAR* Name) { const TArray<TSharedPtr<FJsonValue>>& N = One->GetArrayField(Name); return FVector(N[0]->AsNumber(), N[1]->AsNumber(), N[2]->AsNumber()) * 100; };
		Now.Path = One->GetStringField(TEXT("path")); Now.At = Point(TEXT("at")); Now.Toward = Point(TEXT("toward"));
		One->TryGetNumberField(TEXT("hour"), Now.Hour); One->TryGetNumberField(TEXT("fov"), Now.FOV); One->TryGetStringField(TEXT("say"), Now.Say);
		if (const TArray<TSharedPtr<FJsonValue>>* Spots; One->TryGetArrayField(TEXT("meter"), Spots)) { for (const auto& Spot : *Spots) { Now.Meter.Emplace(Spot->AsArray()[0]->AsNumber(), Spot->AsArray()[1]->AsNumber()); } }
	}
	// The whole sky's light each frame, not a slice of it, so a few frames are enough
	GEngine->Exec(GetWorld(), TEXT("r.SkyLight.RealTimeReflectionCapture.TimeSlice 0"));
}

void AStreetGameMode::ReadMeter(const FPicture& Picture)
{
	constexpr int32 Wide = 640, Tall = 360, Near = 3;
	ASceneCapture2D* Meter = GetWorld()->SpawnActor<ASceneCapture2D>(Picture.At, (Picture.Toward - Picture.At).Rotation());
	USceneCaptureComponent2D* Eye = Meter->GetCaptureComponent2D();
	Eye->TextureTarget = NewObject<UTextureRenderTarget2D>(this); Eye->TextureTarget->RenderTargetFormat = RTF_RGBA32f; Eye->TextureTarget->InitAutoFormat(Wide, Tall);
	Eye->CaptureSource = SCS_SceneColorHDR; Eye->FOVAngle = Picture.FOV; Eye->bCaptureEveryFrame = false; Eye->CaptureScene();
	TArray<FLinearColor> Light; Eye->TextureTarget->GameThread_GetRenderTargetResource()->ReadLinearColorPixels(Light);
	for (const FVector2D& Spot : Picture.Meter)
	{
		FLinearColor All(0, 0, 0, 0); int32 Many = 0;
		for (int32 Y = -Near; Y <= Near; ++Y) { for (int32 X = -Near; X <= Near; ++X, ++Many) { All += Light[FMath::Clamp(int32(Spot.Y * Tall) + Y, 0, Tall - 1) * Wide + FMath::Clamp(int32(Spot.X * Wide) + X, 0, Wide - 1)]; } }
		All /= Many; UE_LOG(LogWalk, Log, TEXT("meter %s (%.2f, %.2f): %.0f nits, red %.0f green %.0f blue %.0f"), *FPaths::GetBaseFilename(Picture.Path), Spot.X, Spot.Y, All.GetLuminance(), All.R, All.G, All.B);
	}
	Meter->Destroy();
}

void AStreetGameMode::NextPicture()
{
	APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const FPicture& Now = Pictures[0];
	if (Settling == 0)
	{
		if (!Now.Say.IsEmpty()) { GEngine->Exec(GetWorld(), *Now.Say); }
		ACameraActor* Camera = GetWorld()->SpawnActor<ACameraActor>(Now.At, (Now.Toward - Now.At).Rotation());
		Camera->GetCameraComponent()->SetFieldOfView(Now.FOV); Camera->GetCameraComponent()->bConstrainAspectRatio = false;
		Player->SetViewTarget(Camera);
		if (Now.Hour >= 0) { Day->Hour = Now.Hour; Day->GoToHour(Now.Hour); Day->Apply(); }
	}
	if (Settling == 6 && Now.Meter.Num()) { ReadMeter(Now); }
	if (++Settling == 7) { FScreenshotRequest::RequestScreenshot(Now.Path, false, false); }
	if (Settling < 9) { return; }
	UE_LOG(LogWalk, Log, TEXT("took %s"), *Now.Path);
	Settling = 0; Pictures.RemoveAt(0);
	if (Pictures.IsEmpty()) { FPlatformMisc::RequestExit(false); }
}
