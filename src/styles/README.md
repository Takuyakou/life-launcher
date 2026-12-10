# src/styles:CSS の持ち主

`src/styles.css` が 9 つのファイルを次の順で読む。**ファイルの数と読む順は変えない**(後に読む物が同じ強さの前の物に勝つので、順を変えると見た目が変わる)。

1. `01-base.css`(変数・土台)
2. `02-viewer-mini.css`
3. `03-do-now.css`
4. `04-settings.css`
5. `05-main-today.css`
6. `06-completion-records.css`
7. `07-titlebar.css`
8. `08-main-layout.css`
9. `09-ui-parts-book.css`

ファイルの名前は分けた時の目安で、中身とは合っていない所がある。どのクラスの見た目をどのファイルが持つかは、下の表で決める。

## 持ち主の決め方

- 区域は、クラス名の頭の 1〜2 語で分ける(例:`todayPickerRow`・`todayPickerSlot` は `todayPicker`、`toastCopy` は `toastCopy`)。
- 持ち主は、その区域のルールが一番多く書かれているファイル(v1.7.0 C0 の時に数えた)。
- **新しいルールは持ち主のファイルに書く**。表に無い小さな区域は、その区域を使う部品に一番近い区域の持ち主に書く。
- 表の区域の組は、v1.7.0 の CSS の整理(C3〜C10)の PR の分け方と同じ。

## 寄せる時の決まり(v1.7.0 C1〜C12)

- `@layer`・CSS Modules・クラス名の変更はしない。
- 同じセレクタで、同じ `@media`・`@container` の中にある物だけをまとめる。まとめた物は、元の中で**最後に出てきた位置**か、持ち主のファイルに置く。宣言は元の順に並べ、後の物が勝つ。
- 動かす前の位置と後の位置の間に、同じ強さで同じ性質を書いた別のルールがあれば、見た目が変わることがある。`npm run css:audit -- --hazards "<セレクタ>" [--to <ファイル>]` で確かめ、出た物は寄せずに残す。
- `:not()` の中にだけ出てくるクラスは、使っていなくても消さない(消すとセレクタの強さが変わる)。
- 合格の条件:`npm run style:compare -- --base <元>` の差 0・基準画像の差 0・`npm run css:audit` の数が減っていること。

## 表

### C3 土台・ダイアログ・重なり・共通の部品

| 区域(クラスの頭)  | 持ち主                 |
| ----------------- | ---------------------- |
| `contextMenu`     | `08-main-layout.css`   |
| `confirmDialog`   | `03-do-now.css`        |
| `modalBackdrop`   | `09-ui-parts-book.css` |
| `uiIcon`          | `09-ui-parts-book.css` |
| `primaryButton`   | `01-base.css`          |
| `uiSmall`         | `09-ui-parts-book.css` |
| `modalTitle`      | `05-main-today.css`    |
| `copyButton`      | `07-titlebar.css`      |
| `iconButton`      | `03-do-now.css`        |
| `toast`           | `03-do-now.css`        |
| `app`             | `01-base.css`          |
| `textInput`       | `03-do-now.css`        |
| `secondaryButton` | `03-do-now.css`        |
| `uiPill`          | `09-ui-parts-book.css` |
| `appTooltip`      | `01-base.css`          |
| `sectionEmpty`    | `05-main-today.css`    |
| `toastCopy`       | `03-do-now.css`        |
| `uiKey`           | `09-ui-parts-book.css` |
| `eyebrow`         | `08-main-layout.css`   |
| `appShell`        | `02-viewer-mini.css`   |
| `quietText`       | `04-settings.css`      |
| `toastIcon`       | `03-do-now.css`        |
| `shortcutBadge`   | `02-viewer-mini.css`   |
| `suggestionChip`  | `02-viewer-mini.css`   |
| `dangerButton`    | `03-do-now.css`        |
| `fieldStack`      | `04-settings.css`      |
| `toastAccent`     | `03-do-now.css`        |
| `dialogActions`   | `04-settings.css`      |
| `uiMenu`          | `09-ui-parts-book.css` |
| `segmentButton`   | `07-titlebar.css`      |
| `toastAction`     | `03-do-now.css`        |
| `modalDrag`       | `07-titlebar.css`      |
| `uiLetter`        | `09-ui-parts-book.css` |

### C4 上の段・窓のボタン・検索の窓

| 区域(クラスの頭) | 持ち主               |
| ---------------- | -------------------- |
| `viewToggle`     | `04-settings.css`    |
| `searchPalette`  | `08-main-layout.css` |
| `firstRun`       | `07-titlebar.css`    |
| `windowControl`  | `07-titlebar.css`    |
| `topSearch`      | `08-main-layout.css` |
| `topBar`         | `07-titlebar.css`    |
| `windowControls` | `07-titlebar.css`    |
| `topTitle`       | `02-viewer-mini.css` |
| `topPills`       | `04-settings.css`    |
| `sidebar`        | `02-viewer-mini.css` |
| `mainPanel`      | `02-viewer-mini.css` |
| `topPill`        | `04-settings.css`    |
| `sidebarDrag`    | `03-do-now.css`      |
| `sidebarGroup`   | `03-do-now.css`      |
| `topBrand`       | `08-main-layout.css` |

### C5 今やる一手

| 区域(クラスの頭)   | 持ち主                      |
| ------------------ | --------------------------- |
| `doNow`            | `03-do-now.css`             |
| `startEnvironment` | `06-completion-records.css` |
| `mainAction`       | `06-completion-records.css` |

### C6 今日の3件・勝利条件・今日やるものを選ぶ

| 区域(クラスの頭)    | 持ち主                      |
| ------------------- | --------------------------- |
| `todayPicker`       | `05-main-today.css`         |
| `todayActivity`     | `06-completion-records.css` |
| `todayRow`          | `05-main-today.css`         |
| `todaySection`      | `05-main-today.css`         |
| `todayStart`        | `03-do-now.css`             |
| `todayRemove`       | `05-main-today.css`         |
| `todayTrigger`      | `03-do-now.css`             |
| `victoryBar`        | `06-completion-records.css` |
| `victoryText`       | `02-viewer-mini.css`        |
| `todayTimer`        | `05-main-today.css`         |
| `victoryInput`      | `02-viewer-mini.css`        |
| `victorySuggestion` | `02-viewer-mini.css`        |
| `todayMeasure`      | `06-completion-records.css` |
| `todayGrid`         | `06-completion-records.css` |
| `todayEmpty`        | `05-main-today.css`         |
| `todayText`         | `03-do-now.css`             |
| `todayInstruction`  | `06-completion-records.css` |
| `todayItem`         | `09-ui-parts-book.css`      |
| `todayCompletion`   | `05-main-today.css`         |
| `focusBand`         | `06-completion-records.css` |
| `todayCompleted`    | `05-main-today.css`         |
| `todayCard`         | `05-main-today.css`         |
| `victoryBadge`      | `06-completion-records.css` |
| `todayProject`      | `09-ui-parts-book.css`      |
| `todayDrag`         | `04-settings.css`           |
| `todayNext`         | `05-main-today.css`         |
| `victoryReward`     | `06-completion-records.css` |

### C7 次の一手・プロジェクト・やりたいこと・サイドバーのボタン

| 区域(クラスの頭)        | 持ち主                      |
| ----------------------- | --------------------------- |
| `nextStep`              | `05-main-today.css`         |
| `quickButton`           | `08-main-layout.css`        |
| `projectIdentity`       | `02-viewer-mini.css`        |
| `quickGroup`            | `09-ui-parts-book.css`      |
| `sourceList`            | `05-main-today.css`         |
| `disclosure`            | `03-do-now.css`             |
| `mainScroll`            | `06-completion-records.css` |
| `disclosureLabel`       | `06-completion-records.css` |
| `disclosureHeader`      | `05-main-today.css`         |
| `launcherOpen`          | `09-ui-parts-book.css`      |
| `disclosureDescription` | `05-main-today.css`         |
| `wishlistGroup`         | `06-completion-records.css` |
| `sourceRow`             | `05-main-today.css`         |
| `wishlistNext`          | `05-main-today.css`         |
| `projectGrid`           | `05-main-today.css`         |
| `rowKey`                | `09-ui-parts-book.css`      |
| `inboxGroup`            | `07-titlebar.css`           |
| `sectionHeading`        | `06-completion-records.css` |
| `sectionAdd`            | `03-do-now.css`             |
| `projectNext`           | `03-do-now.css`             |
| `wishlistAdd`           | `03-do-now.css`             |
| `inboxProject`          | `04-settings.css`           |
| `quickIcon`             | `08-main-layout.css`        |
| `projectsBand`          | `06-completion-records.css` |
| `inboxRow`              | `04-settings.css`           |
| `disclosureCount`       | `05-main-today.css`         |
| `sectionGhost`          | `08-main-layout.css`        |
| `inboxBand`             | `06-completion-records.css` |
| `inboxList`             | `06-completion-records.css` |
| `projectColor`          | `04-settings.css`           |
| `projectDanger`         | `04-settings.css`           |
| `projectActions`        | `04-settings.css`           |
| `projectDrag`           | `04-settings.css`           |
| `sourceProject`         | `05-main-today.css`         |
| `legacyNext`            | `06-completion-records.css` |
| `projectInstruction`    | `04-settings.css`           |
| `sourceReturn`          | `06-completion-records.css` |
| `sourceCompletion`      | `06-completion-records.css` |

### C8 設定・記録・ダイアログの中身

| 区域(クラスの頭)     | 持ち主                      |
| -------------------- | --------------------------- |
| `weeklyPlanning`     | `09-ui-parts-book.css`      |
| `buttonEdit`         | `04-settings.css`           |
| `projectTimer`       | `04-settings.css`           |
| `softwareReset`      | `04-settings.css`           |
| `recordsAccordion`   | `06-completion-records.css` |
| `settingsDisplay`    | `06-completion-records.css` |
| `recordsTab`         | `06-completion-records.css` |
| `recordsCompact`     | `06-completion-records.css` |
| `shortcutCapture`    | `04-settings.css`           |
| `completionFollowup` | `06-completion-records.css` |
| `importDialog`       | `07-titlebar.css`           |
| `timerComplete`      | `04-settings.css`           |
| `completionParticle` | `06-completion-records.css` |
| `recordsStats`       | `02-viewer-mini.css`        |
| `builderSource`      | `03-do-now.css`             |
| `importStep`         | `07-titlebar.css`           |
| `importItem`         | `07-titlebar.css`           |
| `settingsTab`        | `04-settings.css`           |
| `settingsButton`     | `04-settings.css`           |
| `displayTarget`      | `04-settings.css`           |
| `importPreview`      | `07-titlebar.css`           |
| `importGroup`        | `07-titlebar.css`           |
| `settingsWeekly`     | `09-ui-parts-book.css`      |
| `maintenanceGroup`   | `04-settings.css`           |
| `dropGroup`          | `04-settings.css`           |
| `recordsInline`      | `06-completion-records.css` |
| `settingsSave`       | `04-settings.css`           |
| `settingsSection`    | `04-settings.css`           |
| `completionDone`     | `06-completion-records.css` |
| `recordsAction`      | `06-completion-records.css` |
| `recordsSession`     | `06-completion-records.css` |
| `importDrop`         | `07-titlebar.css`           |
| `recordsView`        | `06-completion-records.css` |
| `settingsDialog`     | `04-settings.css`           |
| `maintenanceReset`   | `04-settings.css`           |
| `settingsGuide`      | `04-settings.css`           |
| `weeklyFocus`        | `09-ui-parts-book.css`      |

### C9 タイマー・ミニ

| 区域(クラスの頭) | 持ち主                 |
| ---------------- | ---------------------- |
| `expandedTimer`  | `02-viewer-mini.css`   |
| `runningPause`   | `09-ui-parts-book.css` |
| `runningStop`    | `09-ui-parts-book.css` |
| `timerClock`     | `02-viewer-mini.css`   |
| `timerStart`     | `08-main-layout.css`   |
| `numberDrag`     | `02-viewer-mini.css`   |
| `timerPreset`    | `02-viewer-mini.css`   |
| `miniIcon`       | `02-viewer-mini.css`   |
| `runningBadge`   | `03-do-now.css`        |
| `timerState`     | `02-viewer-mini.css`   |
| `windowTimer`    | `07-titlebar.css`      |
| `timerMeta`      | `02-viewer-mini.css`   |
| `timerProgress`  | `02-viewer-mini.css`   |
| `timerExpand`    | `02-viewer-mini.css`   |

### C10 辞書・手順書・本・使い方

| 区域(クラスの頭)       | 持ち主                      |
| ---------------------- | --------------------------- |
| `helpGuide`            | `03-do-now.css`             |
| `instructionTree`      | `01-base.css`               |
| `dictionaryWindow`     | `01-base.css`               |
| `dictionaryTile`       | `01-base.css`               |
| `instructionMarkdown`  | `02-viewer-mini.css`        |
| `instructionProject`   | `01-base.css`               |
| `dictionaryPage`       | `01-base.css`               |
| `dictionarySearch`     | `01-base.css`               |
| `bookPage`             | `09-ui-parts-book.css`      |
| `instructionSidebar`   | `01-base.css`               |
| `dictionaryResize`     | `01-base.css`               |
| `dictionarySettings`   | `09-ui-parts-book.css`      |
| `instructionSearch`    | `01-base.css`               |
| `instructionPicker`    | `06-completion-records.css` |
| `dictionaryTaskbar`    | `04-settings.css`           |
| `bookSeg`              | `09-ui-parts-book.css`      |
| `bookZone`             | `09-ui-parts-book.css`      |
| `dictionaryTitlebar`   | `09-ui-parts-book.css`      |
| `instructionExternal`  | `01-base.css`               |
| `instructionEditor`    | `01-base.css`               |
| `bookProgress`         | `09-ui-parts-book.css`      |
| `dictionarySize`       | `01-base.css`               |
| `instructionOperation` | `01-base.css`               |
| `bookStage`            | `09-ui-parts-book.css`      |
| `dictionaryLaunch`     | `01-base.css`               |
| `instructionHeader`    | `01-base.css`               |
| `instructionIcon`      | `01-base.css`               |
| `instructionFile`      | `01-base.css`               |
| `instructionContext`   | `01-base.css`               |
| `instructionFolder`    | `04-settings.css`           |
| `bookCheck`            | `09-ui-parts-book.css`      |
| `instructionShell`     | `01-base.css`               |
| `dictionaryIcon`       | `01-base.css`               |
| `instructionDocument`  | `02-viewer-mini.css`        |
| `instructionEmpty`     | `02-viewer-mini.css`        |
| `instructionUnsaved`   | `02-viewer-mini.css`        |
