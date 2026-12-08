import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";

// V170 R1: the IPC list is a plain ESM script, loaded by URL and typed here.

type Param = { name: string; type: string };
type Command = { name: string; options?: string; async: boolean; params: Param[]; returns: string };
type IpcList = { handler: string[]; commands: Command[] };
type Engine = {
  parseCommands: (source: string) => Command[];
  parseHandlerNames: (source: string) => string[];
  buildIpcList: (files: Record<string, string>) => IpcList;
  compareIpcLists: (base: IpcList, head: IpcList) => string[];
};

const engineUrl = pathToFileURL(join(process.cwd(), "scripts", "ipc-list.mjs")).href;
let engine: Engine;

beforeAll(async () => {
  engine = (await import(engineUrl)) as Engine;
});

const COMMANDS = `
use tauri::State;

#[tauri::command]
pub fn load_config(
    app: AppHandle,
    state: State<'_, AppState>, // the shared state
) -> Result<LoadConfigResponse, String> {
    todo!()
}

/// Not a command.
pub fn helper(value: u8) -> u8 { value }

#[tauri::command(async)]
#[allow(clippy::needless_pass_by_value)]
pub async fn read_page(path: String, mut index: usize, map: HashMap<String, Vec<u8>>) {
    let _ = (path, index, map);
}
`;

const LIB = `
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            read_page,
            commands::config::load_config, // the config
        ])
        .run(tauri::generate_context!())
        .expect("error while running");
}
`;

describe("parseCommands", () => {
  test("takes the name, parameters and return type of each command", () => {
    expect(engine.parseCommands(COMMANDS)).toEqual([
      {
        name: "load_config",
        async: false,
        params: [
          { name: "app", type: "AppHandle" },
          { name: "state", type: "State<'_,AppState>" },
        ],
        returns: "Result<LoadConfigResponse,String>",
      },
      {
        name: "read_page",
        options: "async",
        async: true,
        params: [
          { name: "path", type: "String" },
          { name: "index", type: "usize" },
          { name: "map", type: "HashMap<String,Vec<u8>>" },
        ],
        returns: "",
      },
    ]);
  });
});

describe("parseHandlerNames", () => {
  test("takes the names in generate_handler!, by their last path segment", () => {
    expect(engine.parseHandlerNames(LIB)).toEqual(["load_config", "read_page"]);
  });
});

describe("compareIpcLists", () => {
  const files = { "src-tauri/src/lib.rs": LIB, "src-tauri/src/commands/config.rs": COMMANDS };

  test("moving a command to another file, or respacing a type, is not a difference", () => {
    const moved = {
      "src-tauri/src/lib.rs": LIB,
      "src-tauri/src/commands/config/load.rs": COMMANDS.replace(
        "State<'_, AppState>",
        "State<'_,  AppState >",
      ),
    };
    expect(engine.compareIpcLists(engine.buildIpcList(files), engine.buildIpcList(moved))).toEqual(
      [],
    );
  });

  test("a changed parameter type, a renamed command and a dropped handler name show", () => {
    const changed = {
      "src-tauri/src/lib.rs": LIB.replace("read_page,", ""),
      "src-tauri/src/commands/config.rs": COMMANDS.replace("index: usize", "index: u32").replace(
        "fn load_config",
        "fn load_settings",
      ),
    };
    const differences = engine.compareIpcLists(
      engine.buildIpcList(files),
      engine.buildIpcList(changed),
    );
    expect(differences).toContain("- handler read_page");
    expect(differences.some((line) => line.startsWith('- command {"name":"load_config"'))).toBe(
      true,
    );
    expect(differences.some((line) => line.startsWith('+ command {"name":"load_settings"'))).toBe(
      true,
    );
    expect(differences.some((line) => line.includes('{"name":"index","type":"u32"}'))).toBe(true);
  });
});
