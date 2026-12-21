# Local game tools

Choose the target project in Studio HQ, open **Jobs**, then choose a local tool.
Each submission writes to a new `HQAssets/<name>-<unique suffix>/` folder in
that project. The job shows the relative paths. Use an optional name of up
to 64 letters, digits, underscores or hyphens. Repeating a job creates a new
folder and preserves earlier work.

Direct tool jobs run locally without Codex calls, cloud generation or
provider keys. A development brief can also delegate these tools to make
assets alongside coding tasks. Planning, development and QA use Codex in
that workflow. Only a direct submission can request a native engine check.

| Tool | Options | Output |
| --- | --- | --- |
| Art | Gem, coin, heart or Custom | Transparent 32–512 px pixel-art PNG |
| Sound | Jump, pickup, hit or Custom | Mono 44.1 kHz, 16-bit PCM WAV |
| Blender | Gem, coin, heart | Low-poly mesh and materials in a binary glTF 2.0 file |
| Unity | Optional project folder | Three PNGs and three WAVs under `Assets/StudioHQ/` |
| Unreal Engine 5 | Optional `.uproject` file or containing directory | The same six sources plus an editor import script |

## Custom assets

Choose **Art → Custom** to preview a tinted star, shield, moon, gem, coin
or heart. Choose an output size from 32 to 512 pixels. The exporter scales
the 32-pixel grid in whole steps to keep edges crisp.

Choose **Sound → Custom** for a sine, square, triangle, sawtooth or filtered
noise effect. Set a start and end frequency of 20–5000 Hz and a duration
of 50–3000 ms. For noise the frequencies control the filter cutoff. Attack
and release control fades at either end. **Play preview** plays a quieter
copy of the generated samples. Exporting does not play any sound.

For assets outside these choices, use **Development** with a specific brief.
For example, ask an artist for an original 24 × 24 torch sprite sheet with
six flame frames, transparent backgrounds and a frame manifest. Ask an
audio worker for a wind loop with a seamless crossfade and a test that
compares the endpoints. Workers can write custom generators and use native
image generation when their Codex session supports it. Include the output
folder, style, format and acceptance checks. Development uses Codex quota.

## Engine packs

Paths are relative to the project selected in HQ. Use a folder such as
`Games/Platformer` or a file such as `Games/Racer/Racer.uproject`. A blank
field checks the project root. When no descriptor exists there, the tool can
still create a starter pack and reports that it skipped project validation.
Supplying a path or choosing native validation requires a matching project.

* **Unity** checks `ProjectSettings/ProjectVersion.txt`, the `Assets` folder,
  and the package manifest if present. Copy the generated `Assets/StudioHQ`
  folder into your Unity project's `Assets` directory after checking for
  conflicts. Unity imports the files. For sprite use, select the PNGs in the
  Inspector, choose Sprite (2D and UI), set Filter Mode to Point, and apply.
* **UE5** checks the descriptor JSON, file version and any numeric engine
  association. Import the PNG and WAV files into the Content Browser, or run
  the generated `import_assets.py` from the Unreal Editor with the Python
  Editor Script Plugin enabled. Keep the script with the six source files.
  It requests imports into `/Game/StudioHQ` with replacement disabled.

These offline checks inspect descriptors. They do not compile the project.
Packs stay separate until you import them. Choose **native** only for a
trusted project with a compatible editor and license. Close other editor
instances first. Native mode opens the project and can run its code,
retrieve packages or write editor-generated files. It does not import
the starter pack. Unity runs a headless batch open and checks its exit
status using [Unity Editor command line arguments](https://docs.unity3d.com/6000.0/Documentation/Manual/EditorCommandLineArguments.html).
UE5 runs the [Data Validation commandlet](https://dev.epicgames.com/documentation/en-us/unreal-engine/data-validation-in-unreal-engine).
The editor process has a five-minute time limit.

## Editor discovery

HQ checks standard install folders and absolute PATH entries. To override
discovery, set a variable in the environment that starts HQ and restart HQ.
Use absolute paths to trusted executables outside the selected project.
An invalid override disables that editor. A Windows background launcher
must inherit the same settings as a manually started server.

| Variable | Example value |
| --- | --- |
| `HQ_BLENDER` | `C:\Program Files\Blender Foundation\Blender 4.5\blender.exe` |
| `HQ_UNITY` | `C:\Program Files\Unity\Hub\Editor\6000.1.0f1\Editor\Unity.exe` |
| `HQ_UE5` | `C:\Program Files\Epic Games\UE_5.6\Engine\Binaries\Win64\UnrealEditor-Cmd.exe` |

Blender 4.5 LTS is the tested exporter. HQ also discovers unpacked Windows
builds in `%LOCALAPPDATA%\StudioHQ\tools\blender-<version>-windows-x64`.
Official ZIPs and matching SHA-256 lists are in the
[Blender 4.5 release directory](https://download.blender.org/release/Blender4.5/).
The export uses factory startup, offline mode and the bundled
`studio-prop.py` with a 90-second limit. The tool accepts only preset names.
HQ never opens a supplied Blender scene or executes a submitted script.

Run `node --test integrations.test.cjs` for isolated tests of the asset
formats, project checks, cancellation and recovery after a queue restart.
For the browser regression test, set `HQ_TEST_BROWSER` to the absolute
path of your Edge or Chrome executable and run `node --test jobs-form.test.cjs`.
It uses a temporary project, isolated headless profile and zero Codex slots.
