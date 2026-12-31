#include "Visitor.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Daylight.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"

AVisitor::AVisitor()
{
	Eyes = CreateDefaultSubobject<UCameraComponent>(TEXT("Eyes"));
	Eyes->SetupAttachment(GetCapsuleComponent());
	Eyes->bUsePawnControlRotation = true;
	bUseControllerRotationYaw = true;

	UCharacterMovementComponent* Legs = GetCharacterMovement();
	Legs->GetNavAgentPropertiesRef().bCanCrouch = true;
	Legs->MaxAcceleration = 900.f;              // about a tenth of a second to get going, so it feels like a body and not a cursor
	Legs->BrakingDecelerationWalking = 900.f;
	Legs->MaxStepHeight = 25.f;                 // a tall stair is 20
	Legs->SetWalkableFloorAngle(40.f);
}

void AVisitor::Stand()
{
	// Shoulders are about 45 cm across. A real person turns them to get by, so this is narrower, and doors and table ends stay passable.
	const float Radius = 18.f, Half = FMath::Max(EyeHeight + 10.f, Radius * 2.f) / 2.f;
	GetCapsuleComponent()->SetCapsuleSize(Radius, Half);
	BaseEyeHeight = EyeHeight - Half;
	Eyes->SetRelativeLocation(FVector(0, 0, BaseEyeHeight));
	Eyes->SetFieldOfView(FieldOfView);
	GetCharacterMovement()->SetCrouchedHalfHeight(Half * .62f);
	GetCharacterMovement()->MaxWalkSpeedCrouched = Pace * .5f;
	SetPace(Pace);
}

void AVisitor::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Stand();
}

void AVisitor::BeginPlay()
{
	Super::BeginPlay();
	Stand();
}

void AVisitor::Tick(float Seconds)
{
	Super::Tick(Seconds);
	const APlayerController* Hands = GetController<APlayerController>();
	if (!Hands || !InputEnabled()) { return; }
	const auto Down = [Hands](const FKey& One, const FKey& Other) { return Hands->IsInputKeyDown(One) || Hands->IsInputKeyDown(Other) ? 1.f : 0.f; };
	Forward(Down(EKeys::W, EKeys::Up) - Down(EKeys::S, EKeys::Down));
	Right(Down(EKeys::D, EKeys::Right) - Down(EKeys::A, EKeys::Left));
}

void AVisitor::SetPace(float Speed) { GetCharacterMovement()->MaxWalkSpeed = Speed; }

void AVisitor::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	// Keys are bound here and not in input assets, so a level needs nothing but this class. A project that wants remapping should make its own actions.
	const auto Hold = [this, Input](const FKey& Key, float Sign, void (AVisitor::*Move)(float))
	{
		FInputAxisKeyBinding& Bound = Input->BindAxisKey(Key);
		Bound.AxisDelegate.GetDelegateForManualSet().BindWeakLambda(this, [this, Sign, Move](float Value) { (this->*Move)(Value * Sign); });
	};
	// Only for things that slide or turn. Unreal takes a button here and it works, but it's a mistake to it, so the walking keys are read in Tick.
	Hold(EKeys::Gamepad_LeftY, 1.f, &AVisitor::Forward);
	Hold(EKeys::Gamepad_LeftX, 1.f, &AVisitor::Right);
	Hold(EKeys::MouseX, 1.f, &AVisitor::AddControllerYawInput);
	Hold(EKeys::MouseY, -1.f, &AVisitor::AddControllerPitchInput);
	Hold(EKeys::Gamepad_RightX, 1.f, &AVisitor::StickYaw);
	Hold(EKeys::Gamepad_RightY, -1.f, &AVisitor::StickPitch);
	Hold(EKeys::MouseWheelAxis, 1.f, &AVisitor::Wheel);
	Input->BindKey(EKeys::LeftShift, IE_Pressed, this, &AVisitor::Run);
	Input->BindKey(EKeys::LeftShift, IE_Released, this, &AVisitor::Walk);
	Input->BindKey(EKeys::C, IE_Pressed, this, &AVisitor::Down);
	Input->BindKey(EKeys::C, IE_Released, this, &AVisitor::Up);
	Input->BindKey(LaterKey, IE_Pressed, this, &AVisitor::Later);
	Input->BindKey(EarlierKey, IE_Pressed, this, &AVisitor::Earlier);
	Input->BindKey(EKeys::Gamepad_RightShoulder, IE_Pressed, this, &AVisitor::Later);
	Input->BindKey(EKeys::Gamepad_LeftShoulder, IE_Pressed, this, &AVisitor::Earlier);
}

void AVisitor::Forward(float Value) { AddMovementInput(FRotator(0, GetControlRotation().Yaw, 0).Vector(), Value); }
void AVisitor::Right(float Value) { AddMovementInput(FRotator(0, GetControlRotation().Yaw + 90.f, 0).Vector(), Value); }
void AVisitor::StickYaw(float Value) { AddControllerYawInput(Value * 50.f * GetWorld()->GetDeltaSeconds()); }
void AVisitor::StickPitch(float Value) { AddControllerPitchInput(Value * 35.f * GetWorld()->GetDeltaSeconds()); }
void AVisitor::Wheel(float Value) { if (Value != 0.f) Turn(Value); }

void AVisitor::Turn(float Clicks)
{
	for (TActorIterator<ADaylight> It(GetWorld()); It; ++It) It->Nudge(Clicks * HoursAClick);
}
