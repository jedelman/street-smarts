using UnrealBuildTool;

public class StreetSmartsTarget : TargetRules
{
	public StreetSmartsTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("StreetSmarts");

		// The web build carries only what a browser can use. web/README.md says how it's made.
		if (Target.Platform.ToString() == "Wasm")
		{
			ApplyTrimProfile("WebMinimal");
			bUseLoggingInShipping = true;   // so a browser's console says what went wrong
		}
	}
}
