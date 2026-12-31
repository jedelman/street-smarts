#pragma once

#include "GameFramework/Actor.h"
#include "StreetLife.generated.h"

class AStreetPlace;
struct FBirdFlock;
class FJsonObject;
class UInstancedStaticMeshComponent;
class UStaticMesh;

/** Someone, as their material wants them (Content/Python/make.py): where they are, their four colors, how far through a step they are, how much of a step it is, which way their head is turned, and how much they're saying with their hands. */
struct FLifeFigure
{
	static constexpr int32 Numbers = 8;
	enum { Phase = 4, Step, Look, Hands };
	FTransform At;
	float Says[Numbers] = {};
};

/** A few who are about together, as public/place/people.js writes them down. Where they are is worked out from the clock and nothing else, so everybody is somewhere all the time, and only the ones near enough to see cost anything. */
struct STREETSMARTS_API FLifeParty
{
	struct FOne { double Tall = 1, Side = 0, Behind = 0, Faces = 0; FVector At = FVector::ZeroVector; float Wears[4] = {}; };
	FString Shape;
	bool bWalks = false;             // up and down a stretch of sidewalk, with a rest at each end. Or they stand and talk
	TArray<FVector> Way;             // cm
	TArray<double> Far;              // along it, to each of its points
	double Pace = 0, Rest[2] = {};   // cm a second, and seconds at its start and its end
	double Start = 0;                // seconds on their clock when ours says 0
	double Seen = 0;                 // cm away, and they're no longer drawn
	TArray<FOne> Who;
	double Train = 0, Bend = 0;      // cm from the first of them to the last, and how far before a corner they begin to turn
	FSphere Around;

	/** Nothing if it's all right, or what's wrong. */
	const TCHAR* Read(const FJsonObject& From);
	/** Where each of them is, and how they're standing, at this many seconds. Heads turn to Eye when it's close. */
	void When(double Seconds, const FVector& Eye, TArray<FLifeFigure>& Out) const;

private:
	TArray<FVector> Sums;            // of every place along the way, up to each of its points
	FVector Along(double Distance) const;
	FVector Summed(double Distance) const;
};

/** Draws whoever is near. The place has the shapes and says who there is (StreetPlace.h). One call to the graphics card a shape, however many wear it. */
UCLASS()
class STREETSMARTS_API AStreetLife : public AActor
{
	GENERATED_BODY()

public:
	AStreetLife();
	virtual void Tick(float Seconds) override;
	/** Put everybody where they are at this many seconds, for someone looking from here. */
	void Show(double Seconds, const FVector& Eye);
	/** The birds see someone here, going this many cm a second. How many flocks have just gone up. */
	int32 Mind(double Seconds, const FVector& Eye, double Speed);
	/** Put a flock on its feet. */
	void Stand(FBirdFlock& Flock) const;
	int32 Showing() const;

	UPROPERTY() TObjectPtr<AStreetPlace> Place;

private:
	UPROPERTY() TMap<FString, TObjectPtr<UInstancedStaticMeshComponent>> Drawn;
	TMap<FString, TArray<FLifeFigure>> Figures;   // kept from frame to frame only for its memory
	TArray<FTransform> Moved;
	TArray<float> Said;
	FVector Stood = FVector(1e9);                 // where you were a frame ago
};
