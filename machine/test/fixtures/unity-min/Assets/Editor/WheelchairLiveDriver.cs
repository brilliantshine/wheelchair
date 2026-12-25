using System;
using System.Diagnostics;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

[InitializeOnLoad]
internal static class WheelchairLiveDriver
{
    [Serializable] private class Command { public string id; public string op; public string name; }
    [Serializable] private class Answer { public bool ok; public int pid; public bool dirty; public bool compiling; public string scene; public string error; }
    private const string LastId = "WheelchairLiveDriver.LastId";
    private static readonly string DirectoryPath = Path.Combine("Library", "wheelchair-live");

    static WheelchairLiveDriver()
    {
        if (Application.isBatchMode || AssetDatabase.IsAssetImportWorkerProcess()) return;
        EditorApplication.update += Update;
    }

    private static void Update()
    {
        string commandPath = Path.Combine(DirectoryPath, "cmd.json");
        if (!File.Exists(commandPath)) return;
        Command command;
        try { command = JsonUtility.FromJson<Command>(File.ReadAllText(commandPath)); }
        catch (IOException) { return; }
        if (command == null || String.IsNullOrEmpty(command.id) || command.id == SessionState.GetString(LastId, "")) return;
        // IDs are generated as hexadecimal strings by the harness and are used as file names.
        foreach (char c in command.id) if (!Uri.IsHexDigit(c)) return;
        SessionState.SetString(LastId, command.id);
        var answer = new Answer();
        try
        {
            switch (command.op)
            {
                case "ping": break;
                case "open":
                    if (File.Exists("Assets/Live.unity")) EditorSceneManager.OpenScene("Assets/Live.unity");
                    else { var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene); if (!EditorSceneManager.SaveScene(scene, "Assets/Live.unity")) throw new InvalidOperationException("SaveScene failed"); }
                    break;
                case "edit":
                    new GameObject(command.name);
                    EditorSceneManager.MarkSceneDirty(SceneManager.GetActiveScene());
                    break;
                case "save":
                    if (!EditorSceneManager.SaveScene(SceneManager.GetActiveScene())) throw new InvalidOperationException("SaveScene failed");
                    break;
                default: throw new InvalidOperationException("Unknown operation: " + command.op);
            }
            answer.ok = true;
        }
        catch (Exception e) { answer.error = e.ToString(); }
        var active = SceneManager.GetActiveScene();
        answer.pid = Process.GetCurrentProcess().Id;
        answer.dirty = active.isDirty;
        answer.compiling = EditorApplication.isCompiling;
        answer.scene = active.path;
        string output = Path.Combine(DirectoryPath, "out-" + command.id + ".json");
        string temporary = output + ".tmp";
        File.WriteAllText(temporary, JsonUtility.ToJson(answer));
        if (File.Exists(output)) File.Delete(output);
        File.Move(temporary, output);
    }
}
