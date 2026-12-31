#pragma once

#include "GameFramework/Character.h"
#include "InputCoreTypes.h"
#include "Visitor.generated.h"

class UCameraComponent;

/** Someone standing in a place. Their height, their pace. Mouse or right stick to look, WASD, arrows or left stick to walk, Shift to hurry, C to crouch,
 *  and the wheel or Q and E (or whichever keys you choose) to turn the day, if the level has a Daylight. No input assets to set up. */
UCLASS()
class EXPERTISE_API AVisitor : public ACharacter
{
	GENERATED_BODY()

public:
	AVisitor();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float Seconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;

	/** Floor to eyes, in cm. About 160 for a grown person standing, 120 sitting at a table, 110 for a child of six. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") float EyeHeight = 160.f;
	/** cm a second. 110 is how people walk through a room they're looking at. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") float Pace = 110.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") float Hurry = 260.f;
	/** Degrees across the screen. 90 suits a monitor; a phone held upright wants less. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") float FieldOfView = 80.f;
	/** Hours of daylight for one click of the wheel. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") float HoursAClick = .25f;
	/** The keys that do the same. Choose others in a constructor if E, say, should open things. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") FKey EarlierKey = EKeys::Q;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Visitor") FKey LaterKey = EKeys::E;

	/** Apply the settings above. */
	UFUNCTION(BlueprintCallable, Category = "Visitor") void Stand();

private:
	void Forward(float Value);
	void Right(float Value);
	void Wheel(float Value);
	void StickYaw(float Value);
	void StickPitch(float Value);
	void Run() { SetPace(Hurry); }
	void Walk() { SetPace(Pace); }
	void Down() { Crouch(); }
	void Up() { UnCrouch(); }
	void Later() { Turn(1.f); }
	void Earlier() { Turn(-1.f); }
	void SetPace(float Speed);
	void Turn(float Clicks);

	UPROPERTY(VisibleAnywhere, Category = "Visitor") TObjectPtr<UCameraComponent> Eyes;
};
