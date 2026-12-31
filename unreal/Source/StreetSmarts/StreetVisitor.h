#pragma once

#include "Visitor.h"
#include "StreetVisitor.generated.h"

class AStreetPlace;

/** Someone walking down a street, who can ask about it. They always know whose wall, tree or ground they're looking at, and whose is underfoot. E, or the bottom button on a pad, touches it, as in the web walks,
 *  so here the day turns with the comma and the full stop. The words aren't in the game: it tells the page whose it is, and the page has the rest (public/place/words.js). On a desktop there's no page, so it's only logged. */
UCLASS()
class STREETSMARTS_API AStreetVisitor : public AVisitor
{
	GENERATED_BODY()

public:
	AStreetVisitor();
	virtual void Tick(float Seconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;

	UPROPERTY() TObjectPtr<AStreetPlace> Place;
	/** How far off they can ask about something, in cm. Across a wide street, to the houses on the other side. */
	UPROPERTY(EditAnywhere, Category = "Visitor") float Reach = 4000;
	/** How far they can walk off, in cm, before we take it they've finished with what they touched. */
	UPROPERTY(EditAnywhere, Category = "Visitor") float WalksOff = 2500;

	/** The plan's name for it, or nothing. */
	const FString& LookingAt() const { return Sight; }
	const FString& StandingOn() const { return Ground; }
	const FString& Touched() const { return Hand; }

private:
	void Look();
	void Touch();
	void Say(const TCHAR* What, const FString& Who) const;

	FString Sight, Ground, Hand;
	FVector TouchedFrom = FVector::ZeroVector;
	float SinceLook = 0;
};
