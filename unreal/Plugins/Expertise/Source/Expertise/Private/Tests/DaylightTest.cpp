#include "Components/DirectionalLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Daylight.h"
#include "Engine/StaticMesh.h"
#include "Materials/Material.h"
#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

// The answers come from outside Unreal: Skyfield 1.x with JPL's DE421, no air (2026-12-29). Five places, both hemispheres, both sides of noon.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FDaylightSun, "Expertise.Daylight.SunIsWhereItReallyIs", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FDaylightSun::RunTest(const FString&)
{
	struct FCase { const TCHAR* Name; float Lat, Lon, UTC; int32 Y, M, D; float Hour, Height, Bearing; };
	const FCase Cases[] = {
		{ TEXT("London, midsummer noon"), 51.5f, -.12f, 1, 2026, 6, 21, 12.f, 59.48f, 150.99f },
		{ TEXT("New York, December afternoon"), 40.7f, -74.f, -5, 2026, 12, 29, 16.f, 4.98f, 233.39f },
		{ TEXT("Sydney, December morning"), -33.87f, 151.2f, 11, 2026, 12, 21, 9.f, 38.5f, 94.48f },
		{ TEXT("Quito, equinox"), -.18f, -78.47f, -5, 2026, 3, 20, 9.5f, 47.18f, 89.81f },
		{ TEXT("Tokyo, autumn dusk"), 35.68f, 139.7f, 9, 2026, 10, 15, 16.75f, 3.42f, 256.91f },
	};
	ADaylight* Day = NewObject<ADaylight>();
	for (const FCase& C : Cases)
	{
		Day->Latitude = C.Lat; Day->Longitude = C.Lon; Day->HoursFromUTC = C.UTC; Day->Year = C.Y; Day->Month = C.M; Day->Day = C.D; Day->Hour = C.Hour;
		TestNearlyEqual(FString(C.Name) + TEXT(", height"), float(Day->Sun().X), C.Height, .3f);
		TestNearlyEqual(FString(C.Name) + TEXT(", bearing"), float(Day->Sun().Y), C.Bearing, .4f);
	}
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FDaylightWay, "Expertise.Daylight.LightComesFromTheSun", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FDaylightWay::RunTest(const FString&)
{
	ADaylight* Day = NewObject<ADaylight>();   // 40 N, midsummer
	Day->Hour = 7.f;
	TestTrue(TEXT("morning light travels west, away from the sun in the east"), Day->SunlightDirection().Y < -.5);
	TestTrue(TEXT("and down"), Day->SunlightDirection().Z < 0);
	Day->Hour = 12.f;
	TestTrue(TEXT("noon light travels north"), Day->SunlightDirection().X > .1);
	Day->FacingOfX = 180.f;
	TestTrue(TEXT("turn the building round and it travels the other way"), Day->SunlightDirection().X < -.1);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FDaylightLamps, "Expertise.Daylight.LampsComeUpAtDusk", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FDaylightLamps::RunTest(const FString&)
{
	ADaylight* Day = NewObject<ADaylight>();
	Day->Hour = 12.f; TestEqual(TEXT("off at noon"), Day->Lamps(), 0.f);
	Day->Hour = 23.f; TestEqual(TEXT("full at night"), Day->Lamps(), 1.f);
	bool bPartWay = false; float Before = 0.f;
	for (float Hour = 17.f; Hour < 22.f; Hour += .1f)
	{
		Day->Hour = Hour;
		TestTrue(TEXT("never dimmer as the evening goes on"), Day->Lamps() >= Before);
		Before = Day->Lamps(); bPartWay |= Before > .3f && Before < .7f;
	}
	TestTrue(TEXT("and they come up gradually"), bPartWay);
	Day->Month = 2; Day->Day = 31; Day->Hour = 12.f;
	TestTrue(TEXT("31 February still has a sun"), Day->Sun().X > 20.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FDaylightAfterglow, "Expertise.Daylight.CloudsBurnAfterTheGroundGoesDark", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FDaylightAfterglow::RunTest(const FString&)
{
	ADaylight* Day = NewObject<ADaylight>();
	Day->Latitude = 36.85f; Day->Longitude = -76.29f; Day->HoursFromUTC = -4.f; Day->Year = 2026; Day->Month = 8; Day->Day = 30;
	const UDirectionalLightComponent* Sun = Day->FindComponentByClass<UDirectionalLightComponent>();
	auto At = [&](float Hour) { Day->Hour = Hour; Day->Apply(); };
	At(18.f);
	TestTrue(TEXT("before sunset the sun lights the ground"), Sun->LightingChannels.bChannel0 && Sun->Intensity == Day->SunLux);
	At(19.8f);   // about 12 minutes after sunset there
	TestTrue(TEXT("the sun is down"), Day->Sun().X < -2.f && Day->Sun().X > -5.f);
	TestFalse(TEXT("so it lights nothing solid"), Sun->LightingChannels.bChannel0);
	TestEqual(TEXT("but air and cloud still have all of it"), Sun->Intensity, Day->SunLux);
	At(23.f);
	TestEqual(TEXT("and at night it's out"), Sun->Intensity, 0.f);
	return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FDaylightDome, "Expertise.Daylight.BrowsersGetASkyToo", EAutomationTestFlags_ApplicationContextMask | EAutomationTestFlags::ProductFilter)
bool FDaylightDome::RunTest(const FString&)
{
	const ADaylight* Day = NewObject<ADaylight>();
	const UStaticMeshComponent* Dome = Day->FindComponentByClass<UStaticMeshComponent>();
	if (!TestNotNull(TEXT("there's a dome"), Dome)) return false;
	const UStaticMesh* Shell = Dome->GetStaticMesh();
	const UMaterialInterface* Painted = Dome->GetMaterial(0);
	if (!TestNotNull(TEXT("it has a shape"), Shell) || !TestNotNull(TEXT("and a material"), Painted)) return false;
	TestTrue(TEXT("Unreal knows the material is a sky, or nothing would be lit by it"), bool(Painted->GetMaterial()->bIsSky));
	const double Kilometres = Shell->GetBounds().SphereRadius * Dome->GetRelativeScale3D().GetMin() / 100000;
	TestTrue(TEXT("a whole town fits inside it"), Kilometres > 10);
	TestFalse(TEXT("and where the renderer paints its own sky, it stays out of the way"), Dome->GetVisibleFlag());
	return true;
}

#endif
