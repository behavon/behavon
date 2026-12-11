import Behavon, { type Selection } from "behavon";

export interface LetterFrame {
  kind: "letters";
  rows: Selection<string>;
  entered: string;
  updated: string;
  exited: string;
}

export function useLetters() {
  const { document } = Behavon.useSelection<string>();
  const bind = Behavon.useCallback((input: string[]): LetterFrame => {
    const binding = document.selectAll().data(input, letter => letter);
    const entered = binding.enter().data().join("");
    const updated = binding.data().join("");
    const exited = binding.exit().data().join("");
    const rows = binding.join(enter => enter.append(() => ({})));
    return { kind: "letters", rows, entered, updated, exited };
  }, [document]);
  return bind;
}

export function randomLetters() {
  const alphabet = [..."abcdefghijklmnopqrstuvwxyz"];
  for (let n = alphabet.length; n > 0; n--) {
    const i = Math.floor(Math.random() * n);
    [alphabet[i], alphabet[n - 1]] = [alphabet[n - 1]!, alphabet[i]!];
  }
  alphabet.length = Math.floor(6 + Math.random() * 20);
  return alphabet.sort();
}
