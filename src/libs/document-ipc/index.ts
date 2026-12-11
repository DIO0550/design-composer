import {
  DocumentAccessFailure,
  type DocumentAccessFailureReason,
  DocumentAccessFailureReasons,
} from "@/domains/session/document-access-failure";
import { FilePath } from "@/domains/unit/file-path";
import { TauriIpc, type Unsubscribe } from "@/libs/tauri-ipc";
import type { ValueOf } from "@/types/ValueOf";
import { Interop } from "@/utils/Interop";
import { ObjectEx } from "@/utils/ObjectEx";
import { Option } from "@/utils/Option";
import { Result } from "@/utils/Result";

/** Rust の `DocumentIoError`（`src-tauri/src/document/io/error.rs`）と対の、失敗の種類。 */
const IoErrorKinds = {
  NotFound: "notFound",
  PermissionDenied: "permissionDenied",
  InvalidPath: "invalidPath",
  NotChosen: "notChosen",
  InvalidUtf8: "invalidUtf8",
  Io: "io",
} as const;

/**
 * 失敗の種類。
 *
 * `IoErrorKinds` に `ipcFailed` を足したもの。`ipcFailed` だけは TS 側の追加で、Rust の
 * コマンドに届く前後で起きた失敗を指す（コマンド未登録・引数のデシリアライズ失敗・想定外の
 * 戻り値）。これらを `io` に丸めると「ファイル I/O が失敗した」という別の意味になるため分けている。
 */
export type DocumentIpcErrorKind = ValueOf<typeof IoErrorKinds> | "ipcFailed";

/** ファイルの読み書きが失敗した理由と、診断用の原文。 */
export type DocumentIpcError = Readonly<{
  kind: DocumentIpcErrorKind;
  message: string;
}>;

/**
 * 外の失敗を、ドメインが持つ「中身へ届かなかった理由」として読み直す（腐敗防止層の詰め
 * 替え）。**`DocumentIpcError` が features へ出る入口はここだけ。**
 *
 * `notFound` 〜 `io` は Rust の都合、`ipcFailed` は Tauri の都合で決まる語彙なので、そ
 * のままドメインへ渡さずにここで寄せる。`default` を置かずに書いてあるので、Rust 側が種
 * 別を足すとコンパイルエラーになり、寄せ先の判断を必ず通る。
 *
 * 対応の一覧は `__tests__/document-ipc.document-access-failure.test.ts` にある。
 *
 * @param error IPC が返した失敗
 * @returns 同じ失敗を、ドメインの語彙と診断用の原文で表したもの
 */
export function toDocumentAccessFailure(
  error: DocumentIpcError,
): DocumentAccessFailure {
  return DocumentAccessFailure.create(
    toDocumentAccessFailureReason(error.kind),
    error.message,
  );
}

/**
 * 失敗の種別だけを詰め替える。
 *
 * @param kind IPC が返した失敗の種別
 * @returns 対応するドメインの語彙
 */
function toDocumentAccessFailureReason(
  kind: DocumentIpcErrorKind,
): DocumentAccessFailureReason {
  switch (kind) {
    case "notFound":
      return DocumentAccessFailureReasons.Missing;
    case "permissionDenied":
      return DocumentAccessFailureReasons.NotPermitted;
    case "invalidPath":
      return DocumentAccessFailureReasons.UnusablePath;
    case "notChosen":
      return DocumentAccessFailureReasons.Unchosen;
    case "invalidUtf8":
      return DocumentAccessFailureReasons.UndecodableText;
    case "io":
      return DocumentAccessFailureReasons.StorageFailed;
    case "ipcFailed":
      return DocumentAccessFailureReasons.Undelivered;
  }
}

/** 外部（AI・エディタ・git 操作等）による変更の通知。 */
export type DocumentChanged = Readonly<{
  path: FilePath;
  content: string;
}>;

/** `docs/05-architecture.md`「Tauri IPC」が挙げているドキュメントのコマンド名。 */
export type DocumentCommand =
  | "canonicalize_document_path"
  | "load_document"
  | "save_document"
  | "watch_document"
  | "unwatch_document";

/** 外部変更を知らせるイベント名（Rust 側の `DOCUMENT_CHANGED_EVENT` と対）。 */
const DocumentChangedEvent = "document-changed";

/**
 * `document-changed` で届く値の形（Rust 側の `DocumentChanged` と対）。パスはまだ
 * `FilePath` として読んでいない綴りのまま。
 */
type DocumentChangedPayload = Readonly<{ path: string; content: string }>;

/**
 * ドキュメントの永続化 I/O と、その I/O に渡すパスの綴りを寄せる口。IPC を渡るのは常に
 * 生の JSON 文字列で、パース・検証・マイグレーションは呼び出し側（`DocumentJson`）の担当。
 */
export type DocumentIpc = Readonly<{
  /**
   * 同じファイルを指す別の綴りを 1 つの綴りへ寄せる（寄せる範囲は
   * `docs/05-architecture.md`「Tauri IPC」）。
   */
  canonicalize(path: FilePath): Promise<Result<FilePath, DocumentIpcError>>;
  load(path: FilePath): Promise<Result<string, DocumentIpcError>>;
  save(
    path: FilePath,
    content: string,
  ): Promise<Result<void, DocumentIpcError>>;
  watch(path: FilePath): Promise<Result<void, DocumentIpcError>>;
  unwatch(path: FilePath): Promise<Result<void, DocumentIpcError>>;
  /**
   * 外部変更の購読を始め、解除関数を返す。
   */
  subscribeChanged(
    listener: (changed: DocumentChanged) => void,
  ): Promise<Result<Unsubscribe, DocumentIpcError>>;
}>;

/**
 * Rust 側が返した拒否理由が、種別を持つ I/O の失敗として読めるか。
 *
 * @param reason reject された値
 * @returns 種別とメッセージを持つ I/O の失敗として読めれば true
 */
function isDocumentIoError(reason: unknown): reason is DocumentIpcError {
  if (!ObjectEx.isObject(reason)) {
    return false;
  }
  const { kind, message } = reason;
  return (
    typeof message === "string" &&
    Object.values(IoErrorKinds).some((ioErrorKind) => ioErrorKind === kind)
  );
}

/**
 * reject された値を失敗として解釈する。
 *
 * Rust の `Err` はそのまま `DocumentIoError` の形で届くが、コマンドに届く前に
 * Tauri 自身が失敗した場合は文字列で reject される。形で見分けて後者を `ipcFailed` に寄せる。
 *
 * @param reason reject された値
 * @returns Rust 由来ならその失敗、それ以外は `ipcFailed`
 */
function toDocumentIpcError(reason: unknown): DocumentIpcError {
  if (isDocumentIoError(reason)) {
    return reason;
  }
  return { kind: "ipcFailed", message: String(reason) };
}

/**
 * 監視から届いた値が、パスと中身をどちらも文字列で持つか。
 *
 * @param payload 監視イベントで届いた値
 * @returns `path` と `content` がどちらも文字列なら true
 */
function isDocumentChangedPayload(
  payload: unknown,
): payload is DocumentChangedPayload {
  if (!ObjectEx.isObject(payload)) {
    return false;
  }
  const { path, content } = payload;
  return typeof path === "string" && typeof content === "string";
}

/**
 * 監視から届いた値を、パスと中身を持つ通知として読む。
 *
 * @param payload 監視イベントで届いた値
 * @returns パスと中身の対。どちらかが文字列でない・パスがファイル名の要素を持たない
 *   ときは `none`
 */
function toDocumentChanged(payload: unknown): Option<DocumentChanged> {
  if (!isDocumentChangedPayload(payload)) {
    return Option.none;
  }
  const { path, content } = payload;
  return Option.map(FilePath.create(path), (filePath) => ({
    path: filePath,
    content,
  }));
}

/**
 * 戻り値を持たないコマンドの結果。
 *
 * @param result コマンドの呼び出し結果
 * @returns 成功なら中身を捨てた `Result.ok`、失敗はそのまま
 */
function toCompletion(
  result: Result<unknown, DocumentIpcError>,
): Result<void, DocumentIpcError> {
  return Result.map(result, () => undefined);
}

/**
 * 文字列を返すコマンドの戻り値を、文字列として読む。
 *
 * IPC を渡ってくる値に型は無いので、`as` で通さず形を確かめてから返す。
 * 文字列以外が来るのは Rust 側と TS 側の版がずれたときで、コマンドの結果としては扱えない。
 *
 * @param command 値を返したコマンド
 * @param value コマンドが返した値
 * @returns 返った文字列。文字列でなければ `ipcFailed`
 */
function toText(
  command: DocumentCommand,
  value: unknown,
): Result<string, DocumentIpcError> {
  if (typeof value !== "string") {
    return Result.err({
      kind: "ipcFailed",
      message: `${command} が文字列以外を返した: ${String(value)}`,
    });
  }
  return Result.ok(value);
}

/**
/**
 * `load_document` の戻り値を読み込んだ内容として解釈する。
 *
 * @param value `load_document` が返した値
 * @returns 読み込んだ内容。文字列でなければ `ipcFailed`
 */
function toContent(value: unknown): Result<string, DocumentIpcError> {
  return toText("load_document", value);
}

/**
 * `canonicalize_document_path` の戻り値を寄せた綴りとして解釈する。
 *
 * @param value `canonicalize_document_path` が返した値
 * @returns 寄せた綴り。文字列でない・ファイル名の要素を持たないときは `ipcFailed`
 */
function toCanonicalPath(value: unknown): Result<FilePath, DocumentIpcError> {
  return Result.flatMap(toText("canonicalize_document_path", value), (text) => {
    return Interop.toResult<FilePath, DocumentIpcError>(FilePath.create(text), {
      kind: "ipcFailed",
      message: `canonicalize_document_path がファイル名の要素を持たない綴りを返した: ${text}`,
    });
  });
}

/**
 * ドキュメントのファイルの綴りを寄せ、読み書き・監視する口を作る。
 *
 * @param tauriIpc コマンドを呼び、外部変更を購読する IPC
 * @returns 購読の失敗も、コマンドの失敗と同じ種別つきの失敗へ詰め替える口
 */
export function createDocumentIpc(tauriIpc: TauriIpc): DocumentIpc {
  const call = TauriIpc.caller<DocumentCommand, DocumentIpcError>(
    tauriIpc,
    toDocumentIpcError,
  );

  return {
    async canonicalize(path) {
      return Result.flatMap(
        await call("canonicalize_document_path", { path }),
        toCanonicalPath,
      );
    },

    async load(path) {
      return Result.flatMap(await call("load_document", { path }), toContent);
    },

    async save(path, content) {
      return toCompletion(await call("save_document", { path, content }));
    },

    async watch(path) {
      return toCompletion(await call("watch_document", { path }));
    },

    async unwatch(path) {
      return toCompletion(await call("unwatch_document", { path }));
    },

    async subscribeChanged(listener) {
      try {
        const unsubscribe = await tauriIpc.listen(
          DocumentChangedEvent,
          (payload) => {
            // 形が合わない値は配らない。ドキュメント変更として渡せる中身が無く、
            // イベントのコールバックには失敗を返す相手もいないため。
            const changed = toDocumentChanged(payload);
            if (Option.isSome(changed)) {
              listener(changed.value);
            }
          },
        );
        return Result.ok(unsubscribe);
      } catch (reason) {
        return Result.err(toDocumentIpcError(reason));
      }
    },
  };
}
