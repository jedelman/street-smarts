#include "PlaceGiven.h"

#include "Misc/ScopeLock.h"

FPlaceGiven& FPlaceGiven::Get() { static FPlaceGiven One; return One; }

uint8* FPlaceGiven::Begin(int32 NameBytes, int32 Bytes)
{
	if (NameBytes <= 0 || Bytes < 0 || (int64)NameBytes + Bytes > MAX_int32) { return nullptr; }
	ComingName = NameBytes;
	Coming.SetNumUninitialized(NameBytes + Bytes);
	return Coming.GetData();
}

void FPlaceGiven::Give()
{
	if (ComingName == 0) { return; }
	const FUTF8ToTCHAR Text((const ANSICHAR*)Coming.GetData(), ComingName);
	const FString Name = FString::ConstructFromPtrSize(Text.Get(), Text.Length());
	TArray<uint8> Bytes(Coming.GetData() + ComingName, Coming.Num() - ComingName);
	Coming.Empty(); ComingName = 0;
	const FScopeLock Hold(&Lock);
	if (Name != TEXT("place.json")) { Early.Add(Name, MoveTemp(Bytes)); return; }
	List = MoveTemp(Bytes); bNewList = true;
	Tiles.Append(MoveTemp(Early)); Early.Empty();
}

bool FPlaceGiven::TakeList(FString& Out)
{
	TArray<uint8> Bytes;
	{
		const FScopeLock Hold(&Lock);
		if (!bNewList) { return false; }
		bNewList = false; Bytes = MoveTemp(List);
	}
	const FUTF8ToTCHAR Text((const ANSICHAR*)Bytes.GetData(), Bytes.Num());
	Out = FString::ConstructFromPtrSize(Text.Get(), Text.Length());
	return true;
}

bool FPlaceGiven::Take(const FString& File, TArray<uint8>& Bytes)
{
	const FScopeLock Hold(&Lock);
	return Tiles.RemoveAndCopyValue(File, Bytes);
}

void FPlaceGiven::Clear() { const FScopeLock Hold(&Lock); if (!bNewList) { Tiles.Empty(); } }   // if there's a newer list already, these are what it names

#if PLATFORM_WASM
// The browser's end. The page's code runs on the browser's own thread, and the game on another, so the page writes straight into the game's memory and the game picks it up on its next look.
// Addresses cross as doubles, as they do in the rest of Unreal's web platform, so 32 and 64 bit builds are the same here.
#include <emscripten/em_js.h>
#include <emscripten/emscripten.h>
#include <emscripten/proxying.h>
#include <emscripten/threading.h>

extern "C" EMSCRIPTEN_KEEPALIVE double StreetSmartsBegin(int32 NameBytes, int32 Bytes) { uint8* At = FPlaceGiven::Get().Begin(NameBytes, Bytes); return At ? (double)(UPTRINT)At : -1.0; }
extern "C" EMSCRIPTEN_KEEPALIVE void StreetSmartsGive() { FPlaceGiven::Get().Give(); }

EM_JS(void, StreetSmarts_JsOpen, (), {
	window["streetSmartsGive"] = function(Name, Bytes) {
		if ((typeof ABORT !== "undefined" && ABORT) || (typeof runtimeExited !== "undefined" && runtimeExited)) { return false; }
		var Title = new TextEncoder().encode(Name);
		var At = _StreetSmartsBegin(Title.length, Bytes.length);
		if (At < 0) { return false; }
		HEAPU8.set(Title, At);
		HEAPU8.set(Bytes, At + Title.length);
		_StreetSmartsGive();
		return true;
	};
	window.dispatchEvent(new Event("street-smarts-ready"));
});
EM_JS(void, StreetSmarts_JsSolid, (double Held, double Picture), { window.dispatchEvent(new CustomEvent("street-smarts-solid", { detail: { held: Held, picture: Picture } })); });

// It copies the text out first (slice), because a browser won't read text straight from memory that threads share.
EM_JS(void, StreetSmarts_JsMet, (double What, int WhatBytes, double Who, int WhoBytes), {
	var Read = function(At, Bytes) { return new TextDecoder().decode(HEAPU8.slice(At, At + Bytes)); };
	window.dispatchEvent(new CustomEvent("street-smarts-met", { detail: { what: Read(What, WhatBytes), who: Read(Who, WhoBytes) } }));
});

namespace
{
	void OnThePage(void (*Do)(void*), void* With = nullptr)
	{
		if (emscripten_is_main_runtime_thread()) { Do(With); }
		else { emscripten_proxy_async(emscripten_proxy_get_system_queue(), emscripten_main_runtime_thread_id(), Do, With); }
	}
	struct FTook { double Held, Picture; };
	struct FMet { FString What, Who; };
}
void FPlaceGiven::Open() { OnThePage([](void*) { StreetSmarts_JsOpen(); }); }
void FPlaceGiven::Solid(double Held, double Picture) { OnThePage([](void* With) { const TUniquePtr<FTook> Took((FTook*)With); StreetSmarts_JsSolid(Took->Held, Took->Picture); }, new FTook{ Held, Picture }); }
void FPlaceGiven::Met(const TCHAR* What, const FString& Who)
{
	OnThePage([](void* With)
	{
		const TUniquePtr<FMet> Met((FMet*)With); const FTCHARToUTF8 What(*Met->What), Who(*Met->Who);
		StreetSmarts_JsMet((double)(UPTRINT)What.Get(), What.Length(), (double)(UPTRINT)Who.Get(), Who.Length());
	}, new FMet{ What, Who });
}
#else
void FPlaceGiven::Open() {}
void FPlaceGiven::Solid(double, double) {}
void FPlaceGiven::Met(const TCHAR*, const FString&) {}
#endif
