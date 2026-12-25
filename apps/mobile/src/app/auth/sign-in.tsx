import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { MeshBackground } from '@/components/mesh-background';
import { Pressable } from '@/components/pressable';
import { Safe } from '@/components/safe';
import { SignInForm, useSignIn } from '@/components/sign-in-form';
import { useGoBack } from '@/lib/navigate';
import { useT } from '@/store/locale';
import { spacing, useScrollIndicator, useTheme } from '@/theme';

/** Signing in from Settings. The flow itself is components/sign-in-form. */
export default function SignInScreen() {
  const goBack = useGoBack();
  const { colors } = useTheme();
  const scrollIndicator = useScrollIndicator();
  const t = useT();
  const flow = useSignIn(goBack);

  return (
    <View style={styles.fill}>
      <MeshBackground />
      <Safe style={styles.safe} edges={['top', 'bottom']}>
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <View style={styles.header}>
            {/* No way back from the name step: the session already exists, so
                "back" would land on a half-finished sign-up. It's one field. */}
            {flow.phase !== 'name' && (
              <Pressable
                onPress={() => (flow.phase === 'code' ? flow.backToEmail() : goBack())}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={t('common.back')}
              >
                <Ionicons name="chevron-back" size={26} color={colors.ink} />
              </Pressable>
            )}
          </View>

          {/* Scrollable so the button stays reachable on small screens with
              the keyboard up. */}
          <ScrollView {...scrollIndicator} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <SignInForm flow={flow} />
          </ScrollView>
        </KeyboardAvoidingView>
      </Safe>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  body: { padding: spacing.lg, marginTop: spacing.md },
});
