#include "StreetVisitor.h"

#include "Components/InputComponent.h"
#include "PlaceGiven.h"
#include "StreetPlace.h"

DEFINE_LOG_CATEGORY_STATIC(LogVisitor, Log, All);

AStreetVisitor::AStreetVisitor() { EarlierKey = EKeys::Comma; LaterKey = EKeys::Period; }

void AStreetVisitor::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	Input->BindKey(EKeys::E, IE_Pressed, this, &AStreetVisitor::Touch);
	Input->BindKey(EKeys::Gamepad_FaceButton_Bottom, IE_Pressed, this, &AStreetVisitor::Touch);
}

void AStreetVisitor::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if ((SinceLook += Seconds) < .1f) { return; }
	SinceLook = 0; Look();
	if (!Hand.IsEmpty() && FVector::DistSquared2D(GetActorLocation(), TouchedFrom) > FMath::Square(WalksOff)) { Hand.Empty(); Say(TEXT("leave"), Hand); }
}

void AStreetVisitor::Look()
{
	if (!Place) { return; }
	FVector Eye; FRotator Way; GetActorEyesViewPoint(Eye, Way);
	if (FString Now = Place->WhoseIsFirst(Eye, Eye + Way.Vector() * Reach, ECC_Visibility, this); Now != Sight) { Sight = MoveTemp(Now); Say(TEXT("look"), Sight); }
	// What holds them up, so leaves don't count
	if (FString Now = Place->WhoseIsFirst(Eye, Eye - FVector(0, 0, EyeHeight + 100), ECC_Pawn, this); Now != Ground) { Ground = MoveTemp(Now); Say(TEXT("stand"), Ground); }
}

void AStreetVisitor::Touch()
{
	Look();   // what's in front of them now, not a tenth of a second ago
	Hand = Sight; TouchedFrom = GetActorLocation(); Say(TEXT("touch"), Hand);
}

void AStreetVisitor::Say(const TCHAR* What, const FString& Who) const
{
	UE_LOG(LogVisitor, Verbose, TEXT("%s: %s"), What, Who.IsEmpty() ? TEXT("nothing") : *Who);
	FPlaceGiven::Met(What, Who);
}
