using UnrealBuildTool;

public class StreetSmartsEditorTarget : TargetRules
{
	public StreetSmartsEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("StreetSmarts");
	}
}
