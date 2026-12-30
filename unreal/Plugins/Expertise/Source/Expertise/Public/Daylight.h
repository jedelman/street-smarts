#pragma once

#include "GameFramework/Actor.h"
#include "Daylight.generated.h"

class UDirectionalLightComponent;
class ULightComponent;
class USkyAtmosphereComponent;
class USkyLightComponent;
class UStaticMeshComponent;

/** The sky over one real place: its sun by latitude, date and hour, and lamps that come up as it goes down. One of these lights a whole level. */
UCLASS()
class EXPERTISE_API ADaylight : public AActor
{
	GENERATED_BODY()

public:
	ADaylight();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float Seconds) override;

	/** Degrees, north and east positive. A town's is close enough: 10 km moves the sun by a tenth of a degree. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Place") float Latitude = 40.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Place") float Longitude = -75.f;
	/** Hours ahead of UTC on the date below, summer time included. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Place") float HoursFromUTC = -5.f;
	/** Which way the level's +X points, in degrees clockwise from true north. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Place") float FacingOfX = 0.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Time", meta = (ClampMin = 1, ClampMax = 12)) int32 Month = 6;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Time", meta = (ClampMin = 1, ClampMax = 31)) int32 Day = 21;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Time") int32 Year = 2027;
	/** 0 to 24, on the clock on the wall there. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Time", meta = (ClampMin = 0, ClampMax = 24)) float Hour = 12.f;

	/** Lights on actors with this tag are lamps. They come up as the sun goes from LampsStart down to LampsFull, in degrees above the horizon. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lamps") FName LampTag = TEXT("Lamp");
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lamps") float LampsStart = 6.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lamps") float LampsFull = -3.f;

	/** The sun at full strength, high in a clear sky, in real lux. Keep lamps in real candelas and dusk balances by itself. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Light") float SunLux = 100000.f;

	/** Glide to an hour instead of jumping. In game only. */
	UFUNCTION(BlueprintCallable, Category = "Daylight") void GoToHour(float NewHour);
	/** Hours to add or take away, past midnight and round again. */
	UFUNCTION(BlueprintCallable, Category = "Daylight") void Nudge(float Hours) { GoToHour(Wanted + Hours); }
	/** Put sun, sky and lamps where the settings say. */
	UFUNCTION(BlueprintCallable, Category = "Daylight") void Apply();

	/** Where the sun is: degrees above the horizon, and clockwise from true north. */
	UFUNCTION(BlueprintPure, Category = "Daylight") FVector2D Sun() const;
	/** The way sunlight travels, in this level. */
	UFUNCTION(BlueprintPure, Category = "Daylight") FVector SunlightDirection() const;
	/** 0 with the lamps off, 1 full on. */
	UFUNCTION(BlueprintPure, Category = "Daylight") float Lamps() const;

private:
	UPROPERTY(VisibleAnywhere, Category = "Light") TObjectPtr<UDirectionalLightComponent> SunLight;
	UPROPERTY(VisibleAnywhere, Category = "Light") TObjectPtr<USkyAtmosphereComponent> Air;
	UPROPERTY(VisibleAnywhere, Category = "Light") TObjectPtr<USkyLightComponent> SkyLight;
	/** The sky as something to look at, for the renderer browsers and phones get. It can't paint a sky without one, and then the sky lights nothing either: shade goes near black. */
	UPROPERTY(VisibleAnywhere, Category = "Light") TObjectPtr<UStaticMeshComponent> Dome;
	/** Each lamp's own brightness, remembered before we dim it. */
	TMap<TWeakObjectPtr<ULightComponent>, float> Bright;
	float Wanted = 12.f;
};
