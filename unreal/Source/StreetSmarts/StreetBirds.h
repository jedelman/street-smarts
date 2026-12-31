#pragma once

#include "StreetLife.h"

/** A flock, as public/place/birds.js writes it down: what they are, what they do, and a few places they could be, with a spot in each for every one of them.
 *  What they do there comes from the clock, like the people on the sidewalks. They only have to remember which place they're at, because that depends on you. */
struct STREETSMARTS_API FBirdFlock
{
	enum class EHabit : uint8 { Perch, Cling, Hop, Run, Walk, Float };
	struct FSpot { FVector At = FVector::ZeroVector, Out = FVector::ZeroVector; double Faces = 0; };   // Out is away from the trunk, for one that clings to it
	FString Kind;
	EHabit Does = EHabit::Perch;
	TArray<FString> Rests, Flies;        // each one's shape, sitting and on the wing
	TArray<TArray<FSpot>> Places;
	double Seen = 0, Start = 0, Beat = 0, Pace = 0, Long = 0;   // cm; seconds; radians of a wingbeat a second; cm a second; cm of body
	bool bDives = false;                 // or it tips up
	FSphere Around;

	int32 Here = 0, Was = 0;             // which place they're at, and which they came from
	double Left = -1e9, Over = 0;        // when they took off from there, and how far up they have to go to get over what's in between, if there's anything

	bool bStands = false;                // Stand() has been

	/** Nothing if it's all right, or what's wrong. */
	const TCHAR* Read(const FJsonObject& From);
	/** Where one of them is and which way up, at this many seconds, and whether it's flying. */
	FTransform When(int32 One, double Seconds, bool& bFlying) const;
	void Draw(double Seconds, TMap<FString, TArray<FLifeFigure>>& Out) const;
	/** Put the ones on the ground on what's really there, once it is. The page only knows the lots and the streets, and not a house's front steps. */
	void Stand(TFunctionRef<bool(const FVector&, double&)> Height);
	bool IsSettled(double Seconds) const;
	/** Somebody is here, going this fast. If that's too close for one of them, they all go. IsClear says whether there's nothing solid between two spots. */
	bool Mind(double Seconds, const FVector& Eye, double Speed, TFunctionRef<bool(const FVector&, const FVector&)> IsClear);

private:
	FTransform Resting(const FSpot& Spot, int32 One, double Seconds) const;
	double Takes(const FVector& From, const FVector& To) const;
};
