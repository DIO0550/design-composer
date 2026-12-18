Feature: レイヤー名の編集履歴

  Scenario: レイヤー名の変更を取り消してやり直す
    Given 「開く」から "demo.dcmp" を開いている
    When レイヤー "home-title" の名前を "home-caption" に変更する
    Then ツリーのレイヤー名は "home-caption" になる
    When 変更を取り消す
    Then ツリーのレイヤー名は "home-title" になる
    When 変更をやり直す
    Then ツリーのレイヤー名は "home-caption" になる
