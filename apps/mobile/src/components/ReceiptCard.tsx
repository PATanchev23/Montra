import { useState } from 'react';
import { Image, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useReceipt } from '../api/receipts';
import { useT } from '../i18n';
import { radius, space, touch, useColors } from '../theme';
import { Icon } from './Icon';
import { Press } from './Pressable';
import { Skeleton } from './states';
import { Text } from './Text';

/** A transaction's receipt on its page; a tap shows it whole, on black. */
export function ReceiptCard({ businessId, receiptId }: { businessId: string; receiptId: string }) {
  const c = useColors();
  const t = useT();
  const file = useReceipt(businessId, receiptId);
  const [open, setOpen] = useState(false);

  let body;
  if (file.isError) {
    body = (
      <Text variant="subhead" tone="muted" style={styles.note}>
        {t.detail.receiptFailed}
      </Text>
    );
  } else if (!file.data) {
    body = <Skeleton width="100%" height={220} />;
  } else if (file.data.mimeType === 'application/pdf') {
    body = (
      <Text variant="subhead" tone="muted" style={styles.note}>
        {t.detail.receiptPdf}
      </Text>
    );
  } else {
    body = (
      <Press
        onPress={() => setOpen(true)}
        scaleTo={0.98}
        accessibilityRole="imagebutton"
        accessibilityLabel={t.detail.receipt}
      >
        <Image
          source={{ uri: file.data.uri }}
          resizeMode="cover"
          style={[styles.picture, { backgroundColor: c.sunken }]}
          accessibilityIgnoresInvertColors
        />
      </Press>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text variant="subhead" weight="600" tone="ink2" style={styles.label}>
        {t.detail.receipt}
      </Text>
      <View style={[styles.card, { backgroundColor: c.surface }]}>{body}</View>
      {file.data && (
        <Modal
          visible={open}
          animationType="fade"
          presentationStyle="fullScreen"
          onRequestClose={() => setOpen(false)}
          statusBarTranslucent
        >
          <SafeAreaView style={styles.viewer}>
            <Press
              onPress={() => setOpen(false)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t.detail.close}
              style={styles.close}
            >
              <Icon name="close" size={22} color="#ffffff" />
            </Press>
            <Image
              source={{ uri: file.data.uri }}
              resizeMode="contain"
              style={styles.full}
              accessibilityIgnoresInvertColors
            />
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  label: { paddingHorizontal: space.xs },
  card: { borderRadius: radius.panel, overflow: 'hidden' },
  picture: { width: '100%', height: 240 },
  note: { padding: space.lg },
  viewer: { flex: 1, backgroundColor: '#000000' },
  close: {
    alignSelf: 'flex-end',
    width: touch,
    height: touch,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: space.sm,
  },
  full: { flex: 1, width: '100%' },
});
