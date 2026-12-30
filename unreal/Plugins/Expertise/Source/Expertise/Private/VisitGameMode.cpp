#include "VisitGameMode.h"
#include "Visitor.h"

AVisitGameMode::AVisitGameMode()
{
	DefaultPawnClass = AVisitor::StaticClass();
	HUDClass = nullptr;
}
