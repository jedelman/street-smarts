#include "StreetGameMode.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Daylight.h"
#include "Dom/JsonObject.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/FileManager.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "StreetPlace.h"
#include "UObject/ConstructorHelpers.h"
#include "UnrealClient.h"
#include "Visitor.h"

DEFINE_LOG_CATEGORY_STATIC(LogWalk, Log, All);

AStreetGameMode::AStreetGameMode()
{
	PrimaryActorTick.bCanEverTick = true;
	static ConstructorHelpers::FObjectFinderOptional<UMaterialInterface> Street(TEXT("/Game/MA_Street")), Rails(TEXT("/Game/MA_Rails"));
	Solid = Street.Get(); Holes = Rails.Get();
}

FDateTime AStreetGameMode::ListTime() const { return IFileManager::Get().GetTimeStamp(*(Place->Folder / TEXT("place.json"))); }

void AStreetGameMode::StartPlay()
{
	FString Folder = FPaths::ProjectContentDir() / TEXT("Place"), At; float Facing = 0, Hour = 16.5f;
	FParse::Value(FCommandLine::Get(), TEXT("Place="), Folder);
	FParse::Value(FCommandLine::Get(), TEXT("Hour="), Hour);
	bWatch = FParse::Param(FCommandLine::Get(), TEXT("Watch"));

	Place = GetWorld()->SpawnActor<AStreetPlace>();
	Place->Folder = Folder; Place->Solid = Solid; Place->Holes = Holes;
	Seen = ListTime();
	Place->Refresh();

	// Norfolk, Virginia. X is east here, a quarter turn from north.
	Day = GetWorld()->SpawnActor<ADaylight>();
	Day->Latitude = 36.86f; Day->Longitude = -76.3f; Day->HoursFromUTC = -4; Day->FacingOfX = 90; Day->Month = 8; Day->Day = 15; Day->Hour = Hour;
	Day->GoToHour(Hour); Day->Apply();
	UExponentialHeightFogComponent* Haze = GetWorld()->SpawnActor<AExponentialHeightFog>()->GetComponent();
	Haze->SetFogDensity(.006f); Haze->SetFogHeightFalloff(.05f);

	Start = FTransform(FVector(0, 0, 200));
	if (FParse::Value(FCommandLine::Get(), TEXT("At="), At, false))
	{
		FString X, Y; At.Split(TEXT(","), &X, &Y); FParse::Value(FCommandLine::Get(), TEXT("Facing="), Facing);
		Start = FTransform(FRotator(0, Facing, 0), FVector(FCString::Atof(*X), FCString::Atof(*Y), 2) * 100);
	}
	else
	{
		FString Text; TSharedPtr<FJsonObject> Doc; const TArray<TSharedPtr<FJsonValue>>* Views;
		if (FFileHelper::LoadFileToString(Text, *(Folder / TEXT("place.json"))) && FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Doc) && Doc->TryGetArrayField(TEXT("views"), Views) && Views->Num())
		{
			const auto Read = [&](const TCHAR* Name) { const TArray<TSharedPtr<FJsonValue>>& N = (*Views)[0]->AsObject()->GetArrayField(Name); return FVector(N[0]->AsNumber(), N[2]->AsNumber(), N[1]->AsNumber()) * 100; };
			const FVector From = Read(TEXT("at")), To = Read(TEXT("look"));
			Start = FTransform(FRotator(0, (To - From).Rotation().Yaw, 0), From);
		}
	}
	if (FString List; FParse::Value(FCommandLine::Get(), TEXT("Pictures="), List)) { ReadPictures(List); }
	Super::StartPlay();
}

bool AStreetGameMode::PlayerCanRestart_Implementation(APlayerController* Player) { return bLetIn && Super::PlayerCanRestart_Implementation(Player); }
void AStreetGameMode::RestartPlayer(AController* Player) { if (bLetIn) { RestartPlayerAtTransform(Player, Start); } }

void AStreetGameMode::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!bLetIn && Place && Place->IsSolid())
	{
		bLetIn = true;
		// Feet on whatever is under the starting spot
		FHitResult Ground;
		if (GetWorld()->LineTraceSingleByChannel(Ground, Start.GetLocation() + FVector(0, 0, 50), Start.GetLocation() - FVector(0, 0, 1000), ECC_Pawn)) { Start.SetLocation(Ground.ImpactPoint + FVector(0, 0, 90)); }
		for (FConstPlayerControllerIterator It = GetWorld()->GetPlayerControllerIterator(); It; ++It) { RestartPlayer(It->Get()); }
		UE_LOG(LogWalk, Log, TEXT("someone is standing in it, %.2f s after the program started"), FPlatformTime::Seconds() - GStartTime);
	}
	if (bLetIn && Pictures.Num()) { NextPicture(); }
	if (bWatch && (SinceLook += Seconds) > .25f)
	{
		SinceLook = 0;
		const FDateTime Now = ListTime();
		if (Now != FDateTime::MinValue() && Now != Seen) { Seen = Now; Place->Refresh(); }
	}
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
		One->TryGetNumberField(TEXT("hour"), Now.Hour); One->TryGetNumberField(TEXT("fov"), Now.FOV);
	}
	// The whole sky's light each frame, not a slice of it, so a few frames are enough
	GEngine->Exec(GetWorld(), TEXT("r.SkyLight.RealTimeReflectionCapture.TimeSlice 0"));
}

void AStreetGameMode::NextPicture()
{
	APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const FPicture& Now = Pictures[0];
	if (Settling == 0)
	{
		ACameraActor* Camera = GetWorld()->SpawnActor<ACameraActor>(Now.At, (Now.Toward - Now.At).Rotation());
		Camera->GetCameraComponent()->SetFieldOfView(Now.FOV); Camera->GetCameraComponent()->bConstrainAspectRatio = false;
		Player->SetViewTarget(Camera);
		if (Now.Hour >= 0) { Day->Hour = Now.Hour; Day->GoToHour(Now.Hour); Day->Apply(); }
	}
	if (++Settling == 7) { FScreenshotRequest::RequestScreenshot(Now.Path, false, false); }
	if (Settling < 9) { return; }
	UE_LOG(LogWalk, Log, TEXT("took %s"), *Now.Path);
	Settling = 0; Pictures.RemoveAt(0);
	if (Pictures.IsEmpty()) { FPlatformMisc::RequestExit(false); }
}
