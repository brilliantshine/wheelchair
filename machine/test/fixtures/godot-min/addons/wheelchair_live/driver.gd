@tool
extends EditorPlugin

const COMMAND = "res://.godot/wheelchair-live-command.json"

func _process(_delta: float) -> void:
	if not FileAccess.file_exists(COMMAND):
		return
	var input := FileAccess.get_file_as_string(COMMAND)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(COMMAND))
	var command = JSON.parse_string(input)
	if not command is Dictionary or not command.has("id"):
		return
	var op: String = command.get("op", "")
	var hidden := 0
	match op:
		"dirty":
			EditorInterface.open_scene_from_path("res://main.tscn")
			var root := EditorInterface.get_edited_scene_root()
			if root:
				var node := Node.new()
				node.name = "LiveUnsaved"
				root.add_child(node)
				node.owner = root
				EditorInterface.mark_scene_as_unsaved()
		"save":
			EditorInterface.save_scene()
			for dialog in EditorInterface.get_base_control().get_window().find_children("*", "ConfirmationDialog", true, false):
				if dialog.visible:
					dialog.hide()
					hidden += 1
		"play":
			EditorInterface.play_main_scene()
		"stop":
			EditorInterface.stop_playing_scene()
		"ping":
			pass
		_:
			return
	var target := "res://.godot/wheelchair-live-out-%s.json" % command.id
	var temp := target + ".tmp"
	var output := FileAccess.open(temp, FileAccess.WRITE)
	if output:
		output.store_string(JSON.stringify({"id": command.id, "op": op, "hidden_confirmations": hidden}))
		output.close()
		DirAccess.rename_absolute(ProjectSettings.globalize_path(temp), ProjectSettings.globalize_path(target))
