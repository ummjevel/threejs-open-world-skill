[한국어](README.md) · **English**

# threejs-open-world-skill

An agent skill for turning a real street into a 3D browser game. It uses three.js and needs no build step.

It collects what I learned while building a third-person open-world game with AI agents. The game recreates a real shopping street and two office floors. The notes cover what worked, what failed, and the numbers I measured along the way.

The skill documents are written in Korean. Coding agents can read them as they are and answer you in English.

## What's inside

| Location | Contents |
|---|---|
| [`SKILL.md`](SKILL.md) | The workflow and an index of the documents. Start here |
| [`references/`](references) | Architecture, graphics, character motion, physics, traffic and navigation, NPC routines and scripted dialogue, audio, testing, deployment |
| [`references/examples/`](references/examples) | Copies of code used in the game |
| [`references/templates/`](references/templates) | Briefing and handoff templates for agents |
| [`scripts/`](scripts) | Project setup, map data conversion, Blender model generation, headless browser tests |
| [`assets/starter/`](assets/starter) | A minimal game that runs right away |

## Install

For Claude Code, clone the repository into your skills folder. Name the folder `threejs-open-world-game` to match the skill name.

```bash
git clone https://github.com/ummjevel/threejs-open-world-skill ~/.claude/skills/threejs-open-world-game
```

Then ask for something like "Turn my neighborhood into a 3D game I can walk around in." You can also read the documents without an agent.

To run and test the minimal game yourself, you need Node.js and Chrome or Chromium.

```bash
bash ~/.claude/skills/threejs-open-world-game/scripts/setup.sh ~/my-game
source ~/my-game/env.sh
run-test.sh regression
```

## Before you read

- Items in the documents carry a status. `[구현 완료]` (implemented) was run and checked with the code in this repository. `[제작 사례]` (case note) happened while making the game. `[설계 제안]` (proposal) has not been verified yet.
- The code in `references/examples/` was cut out of the game, so some of it does not run on its own. Each folder has a README in Korean.
- The game source, building survey data, and office layout are not included.

## References

### Techniques

| Source | What I took from it | Terms |
|---|---|---|
| [Zambrini/squirrel-view-opus-5-6](https://github.com/Zambrini/squirrel-view-opus-5-6) | Sun-side haze, color grading, blinking and gaze | MIT. Ideas only; the code was written from scratch |
| [Rneayan/gyeongbokgung-procedural-3d](https://github.com/Rneayan/gyeongbokgung-procedural-3d) | Surface grime and wear, before/after comparison from fixed viewpoints | Not open source (all rights reserved). Ideas only; no code or images were used |
| [The Level Design Book](https://book.leveldesignbook.com/process/env-art) | The order of environment art work | Read as reference |
| GDC 2010 [What Happened Here? Environmental Storytelling](https://www.gdcvault.com/play/1012647) | Spaces that tell a story through traces | Session summary only |
| GDC 2021 [Census: The Systemic Backbone](https://gdcvault.com/play/1027360/) | Daily routines and relationships of NPCs | Session summary only |
| [Recast Navigation](https://recastnav.com/) | How pathfinding is structured | Read as reference |
| PJ Accetturo, [GAME.md](https://gist.github.com/theatlas-hub/3b0c9acff4ae13ce65025151faa184ae) (Edition 1, 2026) | How to verify a finished build | Ideas only; the original text is not included |
| CHOI, [36 tips for better AI-made games](https://far-ballcap-854.notion.site/AI-36-CHOI-Threads-4474910757218179ba6edb80ece9f3dd) (Korean, collected from Threads posts) | Separate evaluators, re-measuring the skill when the model changes | Ideas only; the original text is not included |

### Used in the game and tools

| Source | Used for | License |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 3D engine | MIT |
| [n8ao](https://github.com/N8python/n8ao) | Ambient occlusion | CC0 |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | Character models and basic motion | MIT |
| [CMU Motion Capture Database](http://mocap.cs.cmu.edu/) | Fighting and getting-up motion | Terms on the site |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Building outlines, roads, traffic signal locations | ODbL. © OpenStreetMap contributors |
| [Seo et al. (2026)](https://doi.org/10.5281/zenodo.25470797) | Building heights and floor counts | CC BY 4.0 |
| [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) | Character voices | MIT |
| [ACE-Step 1.5](https://github.com/ACE-Step/ACE-Step-1.5) | Background music | MIT |

CMU attribution: The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The models and map data are not in this repository. [`references/licensing.md`](references/licensing.md) (Korean) explains how to use them and under what terms.

### Reviewed but not used

I also looked at [Pokka](https://huggingface.co/bgub/pokka) and the [audio.cpp GGUF collection](https://huggingface.co/audio-cpp/audio.cpp-gguf) when choosing a voice engine.

## License

The documents and code in this repository are released under the [MIT License](LICENSE). The sources listed above keep their own terms.
