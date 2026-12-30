#pragma once

#include "GameFramework/GameModeBase.h"
#include "VisitGameMode.generated.h"

/** Start as a Visitor, with nothing on the screen but the place. */
UCLASS()
class EXPERTISE_API AVisitGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AVisitGameMode();
};
