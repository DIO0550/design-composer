# language: ja
機能: レイヤー名の編集履歴

  シナリオ: レイヤー名の変更を取り消してやり直す
    前提 「開く」から "demo.dcmp" を開いている
    もし レイヤー "home-title" の名前を "home-caption" に変更する
    ならば ツリーのレイヤー名は "home-caption" になる
    もし 変更を取り消す
    ならば ツリーのレイヤー名は "home-title" になる
    もし 変更をやり直す
    ならば ツリーのレイヤー名は "home-caption" になる
