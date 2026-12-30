using UnrealBuildTool;

public class StreetSmarts : ModuleRules
{
	public StreetSmarts(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "Expertise" });
		PrivateDependencyModuleNames.AddRange(new[] { "Json", "RenderCore", "RHI", "PhysicsCore" });
	}
}
