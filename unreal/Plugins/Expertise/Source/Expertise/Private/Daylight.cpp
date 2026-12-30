#include "Daylight.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "Materials/MaterialInterface.h"
#include "Misc/DateTime.h"
#include "SunPosition.h"
#include "UObject/ConstructorHelpers.h"

ADaylight::ADaylight()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));

	SunLight = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
	SunLight->SetupAttachment(RootComponent);
	SunLight->SetMobility(EComponentMobility::Movable);
	SunLight->SetUsingAbsoluteRotation(true);
	SunLight->SetAtmosphereSunLight(true);

	Air = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Air"));
	Air->SetupAttachment(RootComponent);

	SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("Sky"));
	SkyLight->SetupAttachment(RootComponent);
	SkyLight->SetMobility(EComponentMobility::Movable);
	SkyLight->bRealTimeCapture = true;

	// Both are Epic's and come with the engine. The material asks the air what color it is in each direction, so it follows the sun by itself.
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Shell(TEXT("/Engine/EngineSky/SM_SkySphere"));
	static ConstructorHelpers::FObjectFinder<UMaterialInterface> Painted(TEXT("/Engine/EngineSky/M_SimpleSkyDome"));
	Dome = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Dome"));
	Dome->SetupAttachment(RootComponent);
	Dome->SetMobility(EComponentMobility::Movable);
	Dome->SetStaticMesh(Shell.Object);
	Dome->SetMaterial(0, Painted.Object);
	Dome->SetRelativeScale3D(FVector(400.f));   // the size Epic uses it at: the mesh itself is far smaller than a street
	Dome->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Dome->SetCastShadow(false);
	Dome->SetCanEverAffectNavigation(false);
	Dome->SetVisibility(false);
}

FVector2D ADaylight::Sun() const
{
	// A 31st in a 30-day month means the 30th, so dragging the month never lands on a date that isn't there.
	const int32 SafeMonth = FMath::Clamp(Month, 1, 12), SafeDay = FMath::Clamp(Day, 1, FDateTime::DaysInMonth(Year, SafeMonth));
	const int32 Second = FMath::Clamp(FMath::RoundToInt32(Hour * 3600.f), 0, 86399);
	FSunPositionData Found;
	USunPositionFunctionLibrary::GetSunPosition(Latitude, Longitude, HoursFromUTC, false, Year, SafeMonth, SafeDay, Second / 3600, Second / 60 % 60, Second % 60, Found);
	return FVector2D(Found.Elevation - 180.f, Found.Azimuth);   // Epic adds 180 to the height so it can go straight into a rotator
}

FVector ADaylight::SunlightDirection() const
{
	const FVector2D At = Sun();
	return -FRotator(At.X, At.Y - FacingOfX, 0.f).Vector();   // X is north and Y is east, so a compass bearing is a yaw
}

float ADaylight::Lamps() const
{
	return FMath::Clamp((LampsStart - Sun().X) / FMath::Max(LampsStart - LampsFull, .01f), 0.f, 1.f);
}

void ADaylight::Apply()
{
	SunLight->SetWorldRotation(SunlightDirection().Rotation());
	// The air reddens and dims the sun by itself. High clouds go on catching it after the ground has lost it, and that's when a sunset burns deepest,
	// so the sun keeps shining on air and cloud until it's well down. It lets go of everything solid as its top edge sets, or it would light floors from below.
	SunLight->SetIntensity(SunLux * FMath::Clamp((Sun().X + 12.f) / 4.f, 0.f, 1.f));
	const bool bUp = Sun().X > -.83f;
	SunLight->SetLightingChannels(bUp, false, false);

	if (!GetWorld()) return;
	Dome->SetVisibility(GetWorld()->GetFeatureLevel() <= ERHIFeatureLevel::ES3_1);
	if (!SkyLight->IsRealTimeCaptureEnabled()) SkyLight->RecaptureSky();   // someone has switched the live sky off, so look at it again now
	const float On = Lamps();
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		if (!It->ActorHasTag(LampTag)) continue;
		It->ForEachComponent<ULightComponent>(false, [this, On](ULightComponent* Lamp)
		{
			// Only a running game dims lamps. In the editor their brightness is yours to set, and dimming it there would save the dimmed one.
			if (!GetWorld()->IsGameWorld()) return;
			Lamp->SetIntensity(Bright.FindOrAdd(Lamp, Lamp->Intensity) * On);
		});
	}
}

void ADaylight::GoToHour(float NewHour)
{
	Wanted = NewHour;
}

void ADaylight::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Apply();
}

void ADaylight::BeginPlay()
{
	Super::BeginPlay();
	Wanted = Hour;
	Apply();
}

void ADaylight::Tick(float Seconds)
{
	Super::Tick(Seconds);
	// Wanted may run past 24 or below 0, so a nudge over midnight goes the short way. Both come back into the day together.
	if (Wanted < 0.f || Wanted >= 24.f) { const float Turn = FMath::FloorToFloat(Wanted / 24.f) * 24.f; Wanted -= Turn; Hour -= Turn; }
	if (FMath::IsNearlyEqual(Hour, Wanted, .001f)) return;
	Hour = FMath::FInterpTo(Hour, Wanted, Seconds, 4.f);
	const float Shown = Hour;
	Hour = FMath::Fmod(Hour + 24.f, 24.f);
	Apply();
	Hour = Shown;
}
