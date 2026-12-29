import type { InvokeArgs } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";

const DocumentPath = "/tmp/demo.dcmp";
const DocumentText = JSON.stringify({
  formatVersion: "1.1",
  tokens: {},
  components: {},
  artboards: [
    {
      name: "home",
      width: 360,
      height: 240,
      props: { layout: "column" },
      children: [
        {
          name: "home-title",
          type: "Box",
          props: { layout: "column" },
          children: [],
        },
      ],
    },
  ],
});

/** 開始画面で選べるファイルを一つだけ用意する。 */
function invoke(command: string, args: InvokeArgs = {}) {
  switch (command) {
    case "choose_open_document_path":
      return DocumentPath;
    case "canonicalize_document_path":
    case "load_document": {
      const path = "path" in args ? args.path : undefined;
      if (path !== DocumentPath) {
        return Promise.reject("選択されていないファイルです");
      }
      return command === "load_document" ? DocumentText : DocumentPath;
    }
    case "load_app_state":
    case "save_app_state":
    case "save_document":
    case "watch_document":
    case "unwatch_document":
      return null;
  }
  return Promise.reject(`未定義の Tauri コマンド: ${command}`);
}

mockIPC(invoke, { shouldMockEvents: true });
