# Brown Dust 2 L2D Viewer

Website to check the animations of the characters from the gacha game Brown Dust 2.<br/>
If you want to request a feature or report a bug you can open an issue.

## Donations

If you like the work and effort I put into the website and want to help me consider [supporting](https://ko-fi.com/jelosus1).

## License

MIT License

Copyright (c) 2025 Jelosus2

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

## Fork Additions

This fork adds the following features to the original project.

### External Models

Load custom Spine models without modifying the source code.

**Local development only:** External models are loaded from local folders when running `pnpm dev`. They are not available in production builds.

#### 1. Configuration

Create `external-models.yaml` in the project root to specify folders to scan. Subdirectories are scanned recursively.

```yaml
mode: separate # Default mode (optional)
paths:
  - D:\Mods\BrownDust2 # Uses the default mode
  - path: D:\Mods\Replace
    mode: replace
```

Use paths directly without escaping backslashes or surrounding them with quotes.

Refresh the page to rescan the folders.

#### 2. Folder Structure

```text
BrownDust2/
└─ MyModel/                  # Folder name becomes the display name
   ├─ char000101.atlas
   ├─ char000101.skel        # Or .json
   ├─ char000101.png         # All images referenced by the atlas
   ├─ back.png               # Optional: images containing "back" in the filename
   └─ textures/              # Optional: unused images are also treated as backgrounds
```

- Supports Spine **4.1 and 4.2**.
- Each atlas becomes a separate entry (`MyModel`, `MyModel_2`, etc.).
- Atlas and skeleton files are matched by filename.

#### 3. Modes

| Mode                 | Behavior                                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `separate` (default) | Lists models as independent **IM** entries with standalone animation playback and automatic framing. Adds FG / U tags when matching game assets.                                                              |
| `replace`            | Replaces matching game models while preserving their original scene, camera, and background. Adds an IM tag and allows switching back to the original model. Unmatched models remain available as IM entries. |

Use `replace` to view full scenes, including Ultimate Skills and Destiny Guests. `separate` only displays the skeleton itself.

#### 4. Model Matching

Models appear immediately while matching runs in the background.

1. Match the skeleton filename (case-insensitive, without extension) against the server's model index.
2. If no filename match is found, compare file content hashes.
3. In `replace` mode, verify that the model contains the animations, skins, and bones required by the game scene. Incompatible models are not replaced. Details are logged to the browser console with the `[external-models]` prefix.

Models remain playable if the data server is unavailable, but matching tags and replacement will not work.

Folder names are also matched against character names to reuse their portraits and voice lines when possible.

#### Manual Import

Use **Import Spine** in the top-right corner to load files directly. Supports Spine 4.1 and 4.2.

If matching game assets are detected, you can enable **Apply Game Settings**.

Imported models must be re-imported after refreshing the page.

### Interface

- UI translations are stored in `src/locales/*.json`. Add a JSON file to support another language.
- **Settings → Appearance** controls text size and spacing.
- Resize side panels by dragging their edges. Toggle visibility with `[` and `]`.
- **Added** sorting displays imported models first (newest or oldest), followed by game models sorted by release date.

### Custom Background

- The viewer toolbar's background button lets you change the color, select or remove an image, and toggle scene background layers.
- **Edit Background** lets you drag and resize images using eight handles.
- External model backgrounds are applied automatically until a custom background is selected.
- Screenshots and video/PNG sequence exports include the background image when transparency is disabled. Transparent exports preserve transparency.

### A-B Loop

Set **A** and **B** at the current playhead to loop a specific animation segment.

- The selected range is highlighted on the timeline.
- Supports regular animations and cutscene sequences.
- Video and image sequence exports respect the selected range.
- Automatically clears when switching characters or categories, or seeking outside the range.

### Layer Preview

Open the **Layers** tab in the left panel.

Hover over a layer to highlight its corresponding model region in real time. Click to lock the selection.

### Voice Lines

Pausing playback also pauses the character's voice line. Resuming continues from the paused position instead of restarting it.

### Other Improvements

- Navigate the animation list using the up/down arrow keys. The active entry scrolls into view automatically.
- Added a button to reset animation speed to `1.00x`.
- Double-click a character name to copy it.
- Long character names wrap instead of being truncated.
