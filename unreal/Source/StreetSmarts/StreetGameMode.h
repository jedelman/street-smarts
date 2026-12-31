#pragma once

#include "VisitGameMode.h"
#include "StreetGameMode.generated.h"

class ADaylight;
class AStreetLife;
class AStreetPlace;

/** The walk: stands the place up, waits until the ground will hold someone, then lets them in. With -Watch it keeps looking for a new plan and rebuilds what changed around them.
 *  -Place=FOLDER says where the place is. In a browser the page brings it instead (PlaceGiven.h), and may change it whenever it likes. -At=X,Y (metres, from the middle, east and south) and -Facing=DEGREES say where to start, otherwise at the first of the plan's own views. -Hour=17.5 sets the clock.
 *  -Pictures=FILE takes pictures of the running walk and quits: a JSON list of { path, at: [east, south, up], toward, hour, fov, say }, in metres. "say" is a console command to give first, and "meter" a list of [across, down] in the picture, 0 to 1:
 *  it logs the light coming from each, in nits, before any camera has touched it. */
UCLASS()
class STREETSMARTS_API AStreetGameMode : public AVisitGameMode
{
	GENERATED_BODY()

public:
	AStreetGameMode();
	virtual void StartPlay() override;
	virtual void Tick(float Seconds) override;
	virtual bool PlayerCanRestart_Implementation(APlayerController* Player) override;
	virtual void RestartPlayer(AController* Player) override;

private:
	UPROPERTY() TObjectPtr<AStreetPlace> Place;
	UPROPERTY() TObjectPtr<AStreetLife> Life;
	UPROPERTY() TObjectPtr<ADaylight> Day;
	UPROPERTY() TObjectPtr<UMaterialInterface> Solid;
	UPROPERTY() TObjectPtr<UMaterialInterface> Holes;
	UPROPERTY() TObjectPtr<UMaterialInterface> Leaves;
	UPROPERTY() TObjectPtr<UMaterialInterface> Alive;
	FTransform Start;
	bool bWatch = false;
	bool bLetIn = false;
	float SinceLook = 0;

	struct FPicture { FString Path, Say; FVector At, Toward; float Hour = -1, FOV = 80; TArray<FVector2D> Meter; };
	TArray<FPicture> Pictures;
	int32 Settling = 0;
	void ReadPictures(const FString& File);
	void NextPicture();
	void ReadMeter(const FPicture& Picture);
};
