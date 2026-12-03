import { StyleSheet, View } from 'react-native';
import { space, useColors } from '../theme';
import { Text } from './Text';

/*
 * An Ask Montra answer: paragraphs, "- " lists (one level of nesting) and
 * **bold**, as the website shows them. Built from Text only, so nothing in an
 * answer can do more than be read.
 */

/** Notes the app adds to earlier answers for the model ("[Chart shown: …]"); the reader never sees them. */
const NOTE =
  /^[ \t]*\[(?:Chart shown|Receipt added|Change (?:proposed, not applied|being applied|applied|dismissed|failed)):[^\n]*\][ \t]*$/gm;
export const withoutNotes = (text: string) =>
  text
    .replace(NOTE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const BULLET = /^(\s*)(?:[-•*]|\d+[.)])\s+/;
type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; items: { nested: boolean; text: string }[] };

function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      current = null;
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      const item = {
        nested: bullet[1]!.replace(/\t/g, '  ').length >= 2,
        text: line.slice(bullet[0].length),
      };
      if (current?.kind === 'list') current.items.push(item);
      else blocks.push((current = { kind: 'list', items: [item] }));
    } else if (current?.kind === 'paragraph') {
      current.lines.push(line.trim());
    } else {
      blocks.push((current = { kind: 'paragraph', lines: [line.trim()] }));
    }
  }
  return blocks;
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <Text key={i} weight="600">
            {part.slice(2, -2)}
          </Text>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function RichText({ text }: { text: string }) {
  const c = useColors();
  return (
    <View style={styles.blocks}>
      {blocksOf(withoutNotes(text)).map((block, b) =>
        block.kind === 'list' ? (
          <View key={b} style={styles.list}>
            {block.items.map((item, i) => (
              <View key={i} style={[styles.item, item.nested && styles.nested]}>
                <View
                  style={[
                    styles.dot,
                    item.nested
                      ? { borderWidth: 1, borderColor: c.ink2 }
                      : { backgroundColor: c.ink2 },
                  ]}
                />
                <Text style={styles.itemText}>
                  <Inline text={item.text} />
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text key={b}>
            <Inline text={block.lines.join(' ')} />
          </Text>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  blocks: { gap: space.md },
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 10 },
  nested: { paddingLeft: space.lg },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  itemText: { flex: 1 },
});
