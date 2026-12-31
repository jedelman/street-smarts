#pragma once

#include "CoreMinimal.h"
#include "HAL/CriticalSection.h"

/** Where a page leaves a place for the walk to pick up: tiles by name, and then the list that says which of them are standing (public/place/page.js).
 *  In a browser there's no folder to watch, and the page draws the plan with the web walk's own code, so it's the page that brings it. PlaceGiven.cpp has the browser's end.
 *  One thread leaves things, any threads take them. */
class STREETSMARTS_API FPlaceGiven
{
public:
	static FPlaceGiven& Get();

	/** Room for a name, in UTF-8, and then its bytes, or null if there's none. Fill it, then Give(). One at a time. */
	uint8* Begin(int32 NameBytes, int32 Bytes);
	void Give();

	/** The newest list, once. False if there hasn't been one since the last time. */
	bool TakeList(FString& List);
	/** A tile's bytes, once: whoever takes them has the only copy. */
	bool Take(const FString& File, TArray<uint8>& Bytes);
	/** Drop what came with that list and wasn't taken: a tile that was replaced again before anyone looked. */
	void Clear();

	/** Tell the page we're ready to be given a place. */
	static void Open();
	/** Tell the page that all it gave us is solid, how long the last of it held up the game, and how long a picture takes here. Both in milliseconds. The page decides from them how much to bring next. */
	static void Solid(double Held, double Picture);
	/** Tell the page what whoever is walking has met. What is "look", "stand", "touch", or "leave" when they've walked away from what they touched. Who is the plan's name for it, or nothing. The page has the words (public/place/words.js). */
	static void Met(const TCHAR* What, const FString& Who);

private:
	FCriticalSection Lock;             // held only to move things in and out, never while anything is copied
	TMap<FString, TArray<uint8>> Early;   // tiles whose list hasn't come yet. The page may be halfway through the next change while we read the last one
	TMap<FString, TArray<uint8>> Tiles;   // tiles whose list has
	TArray<uint8> List;
	bool bNewList = false;
	TArray<uint8> Coming;              // only the thread that gives touches these two
	int32 ComingName = 0;
};
