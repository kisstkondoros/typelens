"use strict";
import * as vscode from "vscode";

import {
  CodeLensProvider,
  SymbolInformation,
  SymbolKind,
  DocumentSymbol,
  TextDocument,
  CancellationToken,
  CodeLens,
  Range,
  Command,
  Location,
  commands,
} from "vscode";
import { Minimatch } from "minimatch";

export function activate(context: vscode.ExtensionContext) {
  const standardSymbolKindSet = [
    SymbolKind.Method,
    SymbolKind.Function,
    SymbolKind.Property,
    SymbolKind.Class,
    SymbolKind.Interface,
  ];
  const cssSymbolKindSet = [
    SymbolKind.Method,
    SymbolKind.Function,
    SymbolKind.Property,
    SymbolKind.Variable,
  ];

  const SymbolKindInterst = {
    scss: cssSymbolKindSet,
    less: cssSymbolKindSet,
    typescript: standardSymbolKindSet,
    javascript: standardSymbolKindSet,
  };
  class TypeLensConfiguration {
    public exclude: string[] = [];
    public blackbox: string[] = [];
    public blackboxTitle: string = "<< called from blackbox >>";
    public excludeself: boolean = true;
    public singular: string = "{0} reference";
    public plural: string = "{0} references";
    public noreferences: string = "no references found for {0}";
    public unusedcolor: string = "#999";
    public decorateunused: boolean = true;
    public skiplanguages: string[] = ["csharp", "jsonc"];
    public ignorelist: string[] = [
      "ngOnChanges",
      "ngOnInit",
      "ngDoCheck",
      "ngAfterContentInit",
      "ngAfterContentChecked",
      "ngAfterViewInit",
      "ngAfterViewChecked",
      "ngOnDestroy",
    ];

    public showReferencesForMethods = true;
    public showReferencesForFunctions = true;
    public showReferencesForProperties = true;
    public showReferencesForClasses = true;
    public showReferencesForInterfaces = true;
  }

  class AppConfiguration {
    private cachedSettings: TypeLensConfiguration | null = null;
    constructor() {
      vscode.workspace.onDidChangeConfiguration(() => {
        this.cachedSettings = null;
      });
    }

    get extensionName() {
      return "typelens";
    }

    public typeLensEnabled: boolean = true;

    get settings(): TypeLensConfiguration {
      if (!this.cachedSettings) {
        var settings = vscode.workspace.getConfiguration(this.extensionName);
        this.cachedSettings = new TypeLensConfiguration();
        const dynamicSettings = this.cachedSettings as unknown as Record<string, unknown>;
        for (var propertyName in this.cachedSettings) {
          if (settings.has(propertyName)) {
            dynamicSettings[propertyName] = settings.get(propertyName);
          }
        }
      }
      return this.cachedSettings;
    }
  }

  class MethodReferenceLens extends CodeLens {
    constructor(
      range: Range,
      public uri: vscode.Uri,
      public name: string,
      command?: Command
    ) {
      super(range, command);
    }
  }

  class UnusedDecoration {
    ranges: vscode.Range[] = [];
    decoration?: vscode.TextEditorDecorationType;
  }

  class TSCodeLensProvider implements CodeLensProvider {
    config: AppConfiguration;

    private unusedDecorations: Map<string, UnusedDecoration> = new Map<
      string,
      UnusedDecoration
    >();

    constructor() {
      this.config = new AppConfiguration();
    }

    reinitDecorations() {
      var settings = this.config.settings;
      var editor = vscode.window.activeTextEditor;
      if (editor != null) {
        const unusedDecoration = this.unusedDecorations.get(
          editor.document.uri.fsPath
        );
        if (unusedDecoration) {
          const decoration = unusedDecoration.decoration;
          if (unusedDecoration.ranges.length > 0 && decoration) {
            editor.setDecorations(decoration, unusedDecoration.ranges);
          }
          decoration?.dispose();
          unusedDecoration.decoration = undefined;
        }

        if (settings.decorateunused) {
          const nextDecoration = new UnusedDecoration();
          this.unusedDecorations.set(
            editor.document.uri.fsPath,
            nextDecoration
          );
          nextDecoration.decoration =
            vscode.window.createTextEditorDecorationType({
              color: settings.unusedcolor,
            });
        }
      }
    }
    isDocumentSymbol(
      symbol: SymbolInformation | DocumentSymbol
    ): symbol is DocumentSymbol {
      return (symbol as DocumentSymbol).children != null;
    }

    private isExcluded(fileName: string) {
      const exclusionList = this.config.settings.exclude || [];
      return exclusionList.some((pattern) => {
        return new Minimatch(pattern).match(fileName);
      });
    }

    provideCodeLenses(
      document: TextDocument,
      _token: CancellationToken
    ): CodeLens[] | Thenable<CodeLens[]> {
      var settings = this.config.settings;
      this.reinitDecorations();
      if (this.isExcluded(document.uri.fsPath)) {
        return [];
      }
      if (
        !this.config.typeLensEnabled ||
        settings.skiplanguages.indexOf(document.languageId) > -1
      ) {
        return [];
      }

      return commands
        .executeCommand<SymbolInformation[] | DocumentSymbol[]>(
          "vscode.executeDocumentSymbolProvider",
          document.uri
        )
        .then((symbols) => {
          const usedPositions: Record<number, number> = {};
          symbols = symbols || [];

          const flattenedSymbols: {
            kind: SymbolKind;
            name: string;
            range: Range;
          }[] = [];
          const walk = (p: DocumentSymbol) => {
            (p.children || []).forEach((p) => walk(p as any));
            flattenedSymbols.push(p);
          };

          for (let i = 0; i < symbols.length; i++) {
            const symbol = symbols[i];
            if (this.isDocumentSymbol(symbol)) {
              walk(symbol);
            } else {
              if (symbol.location) {
                flattenedSymbols.push({
                  kind: symbol.kind,
                  name: symbol.name,
                  range: symbol.location.range,
                });
              }
            }
          }

          return flattenedSymbols
            .filter((symbolInformation) => {
              var knownInterest: SymbolKind[] | undefined = (
                SymbolKindInterst as Record<string, SymbolKind[]>
              )[document.languageId];
              if (!knownInterest) {
                knownInterest = standardSymbolKindSet;
              }

              const isKnownInterest =
                knownInterest.indexOf(symbolInformation.kind) > -1;
              if (!isKnownInterest) return;

              const isSymbolKindAllowed =
                (symbolInformation.kind === SymbolKind.Method &&
                  this.config.settings.showReferencesForMethods) ||
                (symbolInformation.kind === SymbolKind.Function &&
                  this.config.settings.showReferencesForFunctions) ||
                (symbolInformation.kind === SymbolKind.Property &&
                  this.config.settings.showReferencesForProperties) ||
                (symbolInformation.kind === SymbolKind.Class &&
                  this.config.settings.showReferencesForClasses) ||
                (symbolInformation.kind === SymbolKind.Interface &&
                  this.config.settings.showReferencesForInterfaces);
              return isSymbolKindAllowed;
            })
            .map((symbolInformation) => {
              if (symbolInformation.name == undefined) return;
              const range = symbolInformation.range;
              const isUnsupportedSymbol =
                symbolInformation.name.indexOf(".") > -1 ||
                symbolInformation.name == "<unknown>" ||
                symbolInformation.name == "<function>" ||
                symbolInformation.name.endsWith(" callback") ||
                this.config.settings.ignorelist.indexOf(
                  symbolInformation.name
                ) > -1;

              if (!isUnsupportedSymbol && range) {
                const symbolText = document.getText(range);
                const documentOffset = document.offsetAt(range.start);

                let leftMatch: Range | undefined;
                let rightMatch: Range | undefined;

                if (symbolText.indexOf(symbolInformation.name) > -1) {
                  const maxOffset = documentOffset + symbolText.length;
                  let lookupOffset = documentOffset;
                  while (lookupOffset < maxOffset) {
                    const start = document.positionAt(lookupOffset);
                    const wordRange = document.getWordRangeAtPosition(start);
                    if (
                      wordRange &&
                      document.getText(wordRange) == symbolInformation.name
                    ) {
                      rightMatch = wordRange;
                      break;
                    } else {
                      lookupOffset += symbolInformation.name.length;
                    }
                  }
                } else {
                  const minOffset = Math.max(
                    documentOffset - symbolText.length,
                    0
                  );
                  let lookupOffset = documentOffset;
                  while (lookupOffset > minOffset) {
                    const start = document.positionAt(lookupOffset);
                    const wordRange = document.getWordRangeAtPosition(start);
                    if (
                      wordRange &&
                      document.getText(wordRange) == symbolInformation.name
                    ) {
                      leftMatch = wordRange;
                      break;
                    } else {
                      lookupOffset -= symbolInformation.name.length;
                    }
                  }
                }
                let resultingRange: Range;
                if (!leftMatch && !rightMatch) {
                  resultingRange = range;
                } else if (leftMatch && !rightMatch) {
                  resultingRange = leftMatch;
                } else if (!leftMatch && rightMatch) {
                  resultingRange = rightMatch;
                } else if (leftMatch && rightMatch) {
                  resultingRange =
                    documentOffset - document.offsetAt(leftMatch.start) <
                    document.offsetAt(rightMatch.start) - documentOffset
                      ? leftMatch
                      : rightMatch;
                } else {
                  resultingRange = range;
                }

                var position = document.offsetAt(resultingRange.start);
                if (!usedPositions[position]) {
                  usedPositions[position] = 1;
                  return new MethodReferenceLens(
                    resultingRange,
                    document.uri,
                    symbolInformation.name
                  );
                }
              }
            })
            .filter((item) => item != null);
        });
    }
    resolveCodeLens(
      codeLens: CodeLens,
      _token: CancellationToken
    ): CodeLens | Thenable<CodeLens> {
      if (codeLens instanceof MethodReferenceLens) {
        return commands
          .executeCommand<Location[]>(
            "vscode.executeReferenceProvider",
            codeLens.uri,
            codeLens.range.start
          )
          .then((locations) => {
            var settings = this.config.settings;
            var filteredLocations = locations;
            if (settings.excludeself) {
              filteredLocations = locations.filter((location) => {
                const isSameDocument =
                  codeLens.uri.toString() == location.uri.toString();
                const isLocationOverlaps = codeLens.range.contains(
                  location.range
                );
                const overlapsWithOriginalSymbol =
                  isSameDocument && isLocationOverlaps;
                return !overlapsWithOriginalSymbol;
              });
            }

            const blackboxList = this.config.settings.blackbox || [];
            const nonBlackBoxedLocations = filteredLocations.filter(
              (location) => {
                const fileName = location.uri.path;
                return !blackboxList.some((pattern) => {
                  return new Minimatch(pattern).match(fileName);
                });
              }
            );

            var isSameDocument =
              codeLens.uri == vscode.window.activeTextEditor?.document.uri;
            var message;
            var amount = nonBlackBoxedLocations.length;
            if (amount == 0) {
              message = settings.noreferences;
              message = message.replace("{0}", codeLens.name + "");
            } else if (amount == 1) {
              message = settings.singular;
              message = message.replace("{0}", amount + "");
            } else {
              message = settings.plural;
              message = message.replace("{0}", amount + "");
            }

            if (
              amount == 0 &&
              filteredLocations.length == 0 &&
              isSameDocument &&
              settings.decorateunused
            ) {
              const decorationsForFile = this.unusedDecorations.get(
                codeLens.uri.fsPath
              );
              if (decorationsForFile) {
                decorationsForFile.ranges.push(codeLens.range);
                this.updateDecorations(codeLens.uri);
              }
            }
            if (amount == 0 && filteredLocations.length != 0) {
              return new CodeLens(
                new vscode.Range(
                  codeLens.range.start.line,
                  codeLens.range.start.character,
                  codeLens.range.start.line,
                  90000
                ),
                {
                  command: "",
                  title: settings.blackboxTitle,
                }
              );
            } else if (amount > 0) {
              return new CodeLens(
                new vscode.Range(
                  codeLens.range.start.line,
                  codeLens.range.start.character,
                  codeLens.range.start.line,
                  90000
                ),
                {
                  command: "editor.action.showReferences",
                  title: message,
                  arguments: [
                    codeLens.uri,
                    codeLens.range.start,
                    nonBlackBoxedLocations,
                  ],
                }
              );
            } else {
              return new CodeLens(
                new vscode.Range(
                  codeLens.range.start.line,
                  codeLens.range.start.character,
                  codeLens.range.start.line,
                  90000
                ),
                {
                  command: "editor.action.findReferences",
                  title: message,
                  arguments: [codeLens.uri, codeLens.range.start],
                }
              );
            }
          });
      }
      return codeLens;
    }
    updateDecorations(uri: vscode.Uri) {
      const editor = vscode.window.activeTextEditor;
      if (editor && uri == editor.document.uri) {
        const unusedDecoration = this.unusedDecorations.get(uri.fsPath);
        if (unusedDecoration?.decoration) {
          editor.setDecorations(
            unusedDecoration.decoration,
            unusedDecoration.ranges
          );
        }
      }
    }
  }
  const provider = new TSCodeLensProvider();
  const triggerCodeLensComputation = () => {
    if (!vscode.window.activeTextEditor) return;
    var end = vscode.window.activeTextEditor.selection.end;
    vscode.window.activeTextEditor
      .edit((editbuilder) => {
        editbuilder.insert(end, " ");
      })
      .then(() => {
        commands.executeCommand("undo");
      });
  };
  const disposables: vscode.Disposable[] = context.subscriptions;
  disposables.push(
    commands.registerCommand("typelens.toggle", () => {
      provider.config.typeLensEnabled = !provider.config.typeLensEnabled;
      triggerCodeLensComputation();
    })
  );
  disposables.push(vscode.languages.registerCodeLensProvider(["*"], provider));
  disposables.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        provider.updateDecorations(editor.document.uri);
      }
    })
  );
}
