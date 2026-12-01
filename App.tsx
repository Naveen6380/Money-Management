import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { categories, Category, emptyLedger, emptyPlan, Expense, Goal, Ledger, localDate, moveMonth, parseMoney, validDate } from './budget';

import { Account, clearSession, createAccount, getAccount, hasSession, rememberSession, saveAccount, verifyAccount } from './account';

const storageKey = 'money-management:ledger:v1';
const createExpenseId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
const emojiChoices = '🥰 😍 😘 ☺️ 🥳 🤗 😻 ❤️‍🔥 🫂 😀 😎 ✨ ❤️ ⭐ 🚗 🚌 🚆 🛵 ⛽ 🍔 🍕 🍚 🍜 ☕ 🛒 🛍️ 🧾 💡 🏠 📱 🎓 💊 💰 🐾 🎁 🎬 ✈️'.split(' ');
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const money = (paise: number) => currency.format(paise / 100);
const inputMoney = (paise?: number) => paise === undefined ? '' : String(paise / 100);
const colors = { ink: '#412538', muted: '#725567', paper: '#fff4f8', border: '#efd4e1', accent: '#9c3868', dark: '#742a50', blush: '#fce0ed', red: '#a12e34' };
const orderedCategories = (custom: readonly Category[] = []) => [
  ...categories.filter(category => category !== 'Other'), ...custom, 'Other',
];
const marks: Record<Category, string> = { Transportation: '#ae4c7d', Food: '#d8923b', Bills: '#657cd0', Shopping: '#ad6596', Other: '#8c637b' };

function Action({ label, onPress, secondary = false, disabled = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.action, secondary && styles.secondary, (pressed || disabled) && styles.faded]}>
    <Text style={[styles.actionText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

function Field({ label, value, onChange, numeric = false, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; numeric?: boolean; placeholder?: string;
}) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder}
      placeholderTextColor={colors.muted} keyboardType={numeric ? 'decimal-pad' : 'default'} style={styles.input} />
  </View>;
}

function Progress({ ratio, color, motion, label, hero = false, emoji, previousRatio }: {
  ratio: number; color: string; motion: boolean; label: string; hero?: boolean; emoji?: string; previousRatio?: number;
}) {
  const target = Math.min(1, ratio);
  const [value] = useState(() => new Animated.Value(motion ? Math.min(1, previousRatio ?? 0) : target));
  useEffect(() => {
    if (!motion) {
      value.setValue(target);
      return;
    }
    const animation = Animated.timing(value, {
      toValue: target,
      duration: 460,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [motion, target, value]);
  return <View accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.round(target * 100) }}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(target * 100)}
    style={[styles.track, hero && styles.heroTrack, emoji && styles.emojiTrack]}>
    <Animated.View style={[styles.progress, { width: value.interpolate({
      inputRange: [0, 1], outputRange: ['0%', '100%'],
    }), backgroundColor: color }]}>
      {!!emoji && <View pointerEvents="none" accessible={false} style={styles.progressMarker}>
        <Text style={styles.progressEmoji}>{emoji}</Text>
      </View>}
    </Animated.View>
  </View>;
}

function Dashboard({ account, onUpdate, onLogout }: { account: Account; onUpdate: (account: Account) => void; onLogout: () => Promise<void> }) {
  const { width } = useWindowDimensions();
  const [ledger, setLedger] = useState<Ledger>(emptyLedger);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const month = localDate().slice(0, 7);
  const [historyMonth, setHistoryMonth] = useState('');
  const [historyDate, setHistoryDate] = useState('');
  const [detailCategory, setDetailCategory] = useState<Category | null>(null);
  const [period, setPeriod] = useState<'Daily' | 'Weekly' | 'Monthly'>('Monthly');
  const [filterDate, setFilterDate] = useState(localDate);
  const [goal, setGoal] = useState<Goal>();
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalSaved, setGoalSaved] = useState('');
  const [goalMonthlyTarget, setGoalMonthlyTarget] = useState('');
  const [depositMonth, setDepositMonth] = useState('');
  const [depositAmount, setDepositAmount] = useState('');
  const [profileName, setProfileName] = useState(account.name);
  const [menuOpen, setMenuOpen] = useState(false);
  type Panel = 'overview' | 'plan' | 'expense' | 'emoji' | 'profile' | 'settings' | 'history' | 'historyMonth' | 'historyDate' | 'categoryDetail' | 'goals' | 'goalForm' | 'depositForm';
  const [pageStack, setPageStack] = useState<Panel[]>(['overview']);
  const panel = pageStack[pageStack.length - 1];
  const [emojiCategory, setEmojiCategory] = useState<Category>('Transportation');
  const [emoji, setEmoji] = useState('');
  const [previousExpenses, setPreviousExpenses] = useState<Expense[]>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [motion, setMotion] = useState(false);
  const [transition] = useState(() => new Animated.Value(1));
  const [income, setIncome] = useState('');
  const [budget, setBudget] = useState('');
  const [limits, setLimits] = useState<Partial<Record<Category, string>>>({});
  const [customCategories, setCustomCategories] = useState<Category[]>([]);
  const [categoryName, setCategoryName] = useState('');
  const [editing, setEditing] = useState<Expense>();
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<Category>('Transportation');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setMotion(!preference.matches);
      update();
      preference.addEventListener('change', update);
      return () => preference.removeEventListener('change', update);
    }
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => { if (active) setMotion(!reduced); });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => setMotion(!reduced));
    return () => { active = false; listener.remove(); };
  }, []);

  useEffect(() => {
    transition.setValue(motion ? 0 : 1);
    if (!motion) return;
    const animation = Animated.timing(transition, {
      toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [panel, motion, transition]);

  useEffect(() => {
    AsyncStorage.getItem(storageKey).then(saved => {
      if (saved) setLedger(JSON.parse(saved));
      setReady(true);
    }).catch(() => setError('Could not load your saved expenses. Reopen the app to try again.'));
  }, []);

  const visible = ledger;
  const savedMonths = [...new Set([month, ...Object.keys(ledger.plans), ...ledger.expenses.map(item => item.date.slice(0, 7))])].sort().reverse();
  const availableCategories = orderedCategories(visible.customCategories);
  const plan = visible.plans[month] ?? emptyPlan;
  const previousMonth = moveMonth(month, -1);
  const previousPlan = visible.plans[previousMonth];
  const expenses = visible.expenses.filter(item => item.date.startsWith(month + '-'))
    .sort((left, right) => right.date.localeCompare(left.date));
  const spent = expenses.reduce((total, item) => total + item.amount, 0);
  const monthLabel = formatMonth(month);

  const resetPageFeedback = useCallback(() => {
    setPreviousExpenses(undefined);
    setError('');
    setNotice('');
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);

  function show(next: Panel) {
    resetPageFeedback();
    setPageStack(previous => {
      const index = previous.lastIndexOf(next);
      return index >= 0 ? previous.slice(0, index + 1) : [...previous, next];
    });
  }

  const goBack = useCallback(() => {
    if (saving.current || busy) return true;
    if (pageStack.length <= 1) return false;
    resetPageFeedback();
    setPageStack(previous => previous.slice(0, -1));
    return true;
  }, [busy, pageStack.length, resetPageFeedback]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [goBack]);

  async function save(next: Ledger, destination: typeof panel = 'overview') {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      setLedger(next);
      show(destination);
      if (panel === 'expense') setPreviousExpenses(expenses);
      setNotice(panel === 'depositForm' ? 'Deposit recorded.' : panel === 'goalForm' ? 'Goal saved.' : panel === 'emoji' ? 'Category emoji saved.' : panel === 'plan' ? 'Monthly plan saved.' : editing ? 'Expense updated.' : 'Expense added.');
    } catch {
      setError('Could not save your changes. Please try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function openTransactions(key: Category | null = null) {
    setDetailCategory(key);
    setPeriod('Monthly');
    setFilterDate(localDate());
    show('categoryDetail');
  }

  function openGoal(item?: Goal) {
    setGoal(item);
    setGoalName(item?.name ?? '');
    setGoalTarget(inputMoney(item?.target));
    setGoalSaved(inputMoney(item?.saved));
    setGoalMonthlyTarget(inputMoney(item?.monthlyTarget));
    show('goalForm');
  }

  function saveGoal() {
    const target = parseMoney(goalTarget);
    const saved = parseMoney(goalSaved || '0');
    const monthlyTarget = parseMoney(goalMonthlyTarget);
    if (!goalName.trim() || goalName.trim().length > 60 || !target || !monthlyTarget || saved === null) {
      setError('Enter a goal name up to 60 characters, positive total and monthly targets, and a valid starting amount.');
      return;
    }
    const item = { id: goal?.id ?? createExpenseId(), name: goalName.trim(), target, saved, monthlyTarget, deposits: goal?.deposits };
    const goals = visible.goals ?? [];
    void save({ ...visible, goals: goal ? goals.map(previous => previous.id === goal.id ? item : previous) : [...goals, item] }, 'goals');
  }

  function openDeposit(item: Goal) {
    setGoal(item);
    setDepositMonth(month);
    setDepositAmount('');
    show('depositForm');
  }

  function saveDeposit() {
    const amount = parseMoney(depositAmount);
    if (!goal || !amount || !validDate(depositMonth + '-01') || depositMonth > month) {
      setError('Enter a positive amount and a month in YYYY-MM format, up to the current month.');
      return;
    }
    const updated = { ...goal, deposits: [...(goal.deposits ?? []), { month: depositMonth, amount }] };
    void save({ ...visible, goals: (visible.goals ?? []).map(item => item.id === goal.id ? updated : item) }, 'goals');
  }

  function openPlan() {
    setIncome(inputMoney(visible.plans[month]?.income));
    setBudget(inputMoney(visible.plans[month]?.budget));
    setLimits(Object.fromEntries(availableCategories.map(key => [key, inputMoney(visible.plans[month]?.limits[key])])));
    setCustomCategories(visible.customCategories ?? []);
    setCategoryName('');
    show('plan');
  }

  function selectEmojiCategory(key: Category) {
    setEmojiCategory(key);
    setEmoji(visible.categoryEmojis?.[key] ?? '');
  }

  function saveEmoji() {
    const categoryEmojis = { ...visible.categoryEmojis, [emojiCategory]: emoji };
    void save({ ...visible, categoryEmojis });
  }

  function openExpense(item?: Expense) {
    const today = localDate();
    setEditing(item);
    setAmount(inputMoney(item?.amount));
    setCategory(item?.category ?? 'Transportation');
    setDate(item?.date ?? (today.startsWith(month + '-') ? today : month + '-01'));
    setNote(item?.note ?? '');
    setCustomCategories(visible.customCategories ?? []);
    setCategoryName('');
    show('expense');
  }

  function newCategories(name: string) {
    const normalized = name.trim().replace(/\s+/g, ' ');
    if (!normalized) return customCategories;
    if (normalized.length > 30 || Object.hasOwn(Object.prototype, normalized)) {
      setError('Enter a category name up to 30 characters.');
      return null;
    }
    if (orderedCategories(customCategories).some(key => key.toLowerCase() === normalized.toLowerCase())) {
      setError('That category already exists.');
      return null;
    }
    return [...customCategories, normalized];
  }

  function addCategory() {
    const next = newCategories(categoryName);
    if (!next) return;
    setCustomCategories(next);
    if (panel === 'expense') setCategory(next[next.length - 1]);
    setCategoryName('');
    setError('');
  }

  function savePlan() {
    const monthlyIncome = parseMoney(income);
    const monthlyBudget = parseMoney(budget);
    if (monthlyIncome === null || monthlyBudget === null || monthlyBudget <= 0) {
      setError('Enter a valid monthly income and a spending budget above ₹0.');
      return;
    }
    const nextCategories = newCategories(categoryName);
    if (!nextCategories) return;
    const parsedLimits: typeof plan.limits = {};
    for (const key of orderedCategories(nextCategories)) {
      const value = limits[key]?.trim();
      if (!value) continue;
      const parsed = parseMoney(value);
      if (parsed === null || parsed <= 0) {
        setError('Enter a limit above ₹0 for ' + key + ', or leave it blank.');
        return;
      }
      parsedLimits[key] = parsed;
    }
    void save({ ...visible, customCategories: nextCategories,
      plans: { ...visible.plans, [month]: { income: monthlyIncome, budget: monthlyBudget, limits: parsedLimits } } });
  }

  async function saveExpense() {
    const parsed = parseMoney(amount);
    if (!parsed) return setError('Enter an amount above ₹0 with up to two decimal places.');
    if (!validDate(date) || date.slice(0, 7) > month) return setError('Enter a valid date in YYYY-MM-DD format, in this month or earlier.');
    const nextCategories = newCategories(categoryName);
    if (!nextCategories) return;
    const selectedCategory = categoryName.trim() ? nextCategories[nextCategories.length - 1] : category;
    const item = { id: editing?.id ?? createExpenseId(), amount: parsed, category: selectedCategory, date, note: note.trim() };
    const next = editing ? visible.expenses.map(previous => previous.id === editing.id ? item : previous) : [...visible.expenses, item];
    await save({ ...visible, customCategories: nextCategories, expenses: next });
  }

  return <SafeAreaView style={styles.screen}>
    <Modal visible={menuOpen} transparent animationType="none" onRequestClose={() => setMenuOpen(false)}>
      <SafeAreaView style={styles.menuOverlay}>
        <Pressable accessibilityLabel="Close menu" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
        <View style={styles.menuCard}>
          {(['History', 'Transactions', 'Goals', 'Profile'] as const).map(label =>
            <Pressable key={label} accessibilityRole="button" style={styles.menuItem} onPress={() => {
              setMenuOpen(false);
              if (label === 'Transactions') openTransactions();
              else show(label === 'History' ? 'history' : label === 'Goals' ? 'goals' : 'profile');
            }}><Text style={styles.label}>{label}</Text></Pressable>
          )}
        </View>
      </SafeAreaView>
    </Modal>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <View style={styles.content}>
          <View style={[styles.row, styles.header]}>
            <View style={[styles.row, styles.brand]}><View style={styles.logo}><Text style={styles.logoText}>₹</Text></View><Text style={styles.name}>Monthwise</Text></View>
            {ready && panel === 'overview' && <Pressable accessibilityRole="button" accessibilityLabel="More options"
              onPress={() => setMenuOpen(true)} style={styles.menuTrigger}><Text style={styles.menuDots}>⋮</Text></Pressable>}
          </View>
          <Animated.View style={[styles.panel, { opacity: transition.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
            transform: [{ translateY: transition.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) }] }]}>
          {!ready ? <Text style={styles.body}>{error || 'Loading your ledger…'}</Text> : panel === 'overview' ? <>
            <Text style={styles.title}>Welcome, {account.name}</Text>
            <Text style={styles.body}>{monthLabel}</Text>
            <View style={styles.hero}>
              <View pointerEvents="none" style={styles.halo} />
              <View pointerEvents="none" style={[styles.halo, styles.innerHalo]} />
              <Text style={styles.heroLabel}>{plan.budget === 0 ? 'Spent this month' : spent > plan.budget ? 'Over monthly budget' : 'Monthly budget left'}</Text>
              <Text style={styles.heroAmount}>{money(plan.budget ? Math.abs(plan.budget - spent) : spent)}</Text>
              {plan.budget > 0 && <View style={styles.heroUsage}>
                <Text style={styles.heroLabel}>{Math.round(spent / plan.budget * 100)}% of budget used</Text>
                <Progress ratio={spent / plan.budget} motion={motion} label="Monthly budget used"
                  color={spent > plan.budget ? '#a12e34' : '#9c3868'} hero />
              </View>}
              <View style={styles.heroDetails}>
                {[['Income', plan.income], ['Spent', spent], ['Budget', plan.budget]].map(([label, value]) =>
                  <View key={label} style={styles.metric}><Text style={styles.heroLabel}>{label}</Text><Text style={styles.metricAmount}>{money(Number(value))}</Text></View>
                )}
              </View>
            </View>
            {!plan.budget && !expenses.length && <Text style={styles.body}>Set a monthly plan to track your budget.</Text>}
            <View style={styles.primaryActions}>
              <View style={styles.mainAction}><Action label="+ Add expense" onPress={() => openExpense()} /></View>
              <Action label="Monthly plan" secondary onPress={openPlan} />
            </View>
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
            <View style={[styles.summaryCards, width >= 760 && styles.summaryColumns]}>
            <View style={[styles.card, width >= 760 && styles.summaryCard]}>
              <View style={styles.row}>
                <Text style={styles.heading}>Category limits</Text>
                <Action label="Category emojis" secondary onPress={() => { selectEmojiCategory(availableCategories[0]); show('emoji'); }} />
              </View>
              {availableCategories.map(key => {
                const total = expenses.filter(item => item.category === key).reduce((sum, item) => sum + item.amount, 0);
                const limit = plan.limits[key];
                const over = limit !== undefined && total > limit;
                return <View key={key} style={styles.category}>
                  <View style={styles.row}>
                    <Pressable accessibilityRole="button" accessibilityLabel={'View ' + key + ' details'} style={styles.categoryName}
                      onPress={() => openTransactions(key)}>
                      {visible.categoryEmojis?.[key] ? <Text>{visible.categoryEmojis[key]}</Text> : <View style={[styles.dot, { backgroundColor: marks[key] ?? colors.accent }]} />}
                      <Text style={[styles.label, styles.wrap]}>{key}</Text>
                    </Pressable>
                    <Text style={[styles.body, over && styles.error]}>{money(total)}{limit === undefined ? '' : ' / ' + money(limit)}</Text>
                  </View>
                  {limit !== undefined ? <>
                    <Progress ratio={total / limit} motion={motion} label={key + ' budget used'} emoji={visible.categoryEmojis?.[key]}
                      previousRatio={previousExpenses && previousExpenses.reduce((sum, item) => item.category === key ? sum + item.amount : sum, 0) / limit}
                      color={over ? colors.red : marks[key] ?? colors.accent} />
                    <Text style={[styles.small, over && styles.error]}>{money(Math.abs(limit - total))} {over ? 'over limit' : 'left'}</Text>
                  </> : <Text style={styles.small}>No limit set</Text>}
                </View>;
              })}
            </View>
            <View style={[styles.card, width >= 760 && styles.summaryCard]}>
              <View style={styles.row}><Text style={styles.heading}>Expenses</Text>
                {!!expenses.length && <Text style={styles.label}>{expenses.length} {expenses.length === 1 ? 'entry' : 'entries'}</Text>}
              </View>
              {!expenses.length && <Text style={styles.body}>No expenses recorded this month.</Text>}
              {expenses.map(item => <Pressable key={item.id} accessibilityRole="button"
                accessibilityLabel={'Edit expense ' + (item.note || item.category)}
                onPress={() => openExpense(item)} style={({ pressed }) => [styles.row, styles.expense, pressed && styles.expensePressed]}>
                <View style={styles.expenseIcon}><Text style={styles.expenseInitial}>{visible.categoryEmojis?.[item.category] || item.category.charAt(0).toUpperCase()}</Text></View>
                <View style={styles.expenseDescription}>
                  <Text style={styles.label}>{item.note || item.category}</Text>
                  <Text style={styles.small}>{item.category} · {item.date}</Text>
                </View>
                <Text style={styles.label}>{money(item.amount)}</Text>
              </Pressable>)}
            </View>
            </View>
          </> : panel === 'profile' ? <>
            <View style={styles.row}><Text style={styles.title}>Profile</Text><Action label="Dashboard" secondary onPress={() => show('overview')} /></View>
            <View style={styles.card}>
              <Text style={styles.heading}>{account.name}</Text>
              <Text style={styles.body}>@{account.username}</Text>
              <Action label="Settings" secondary onPress={() => { setProfileName(account.name); show('settings'); }} />
              <Action label="History" secondary onPress={() => show('history')} />
            </View>
          </> : panel === 'settings' ? <>
            <View style={styles.row}><Text style={styles.title}>Settings</Text><Action label="Back to profile" secondary disabled={busy} onPress={() => show('profile')} /></View>
            <View style={styles.card}>
              <Field label="Display name" value={profileName} onChange={setProfileName} />
              <Action label="Save profile" disabled={busy || !profileName.trim()} onPress={async () => {
                if (saving.current) return;
                if (profileName.trim().length > 60) { setError('Use up to 60 characters for your display name.'); return; }
                saving.current = true;
                setBusy(true);
                try {
                  const updated = { ...account, name: profileName.trim() };
                  await saveAccount(updated);
                  onUpdate(updated);
                  show('profile');
                } catch { setError('Could not save your profile. Please try again.'); }
                finally { saving.current = false; setBusy(false); }
              }} />
              <Action label="Log out" secondary disabled={busy} onPress={async () => {
                if (saving.current) return;
                saving.current = true;
                setBusy(true);
                try { await onLogout(); }
                catch { setError('Could not log out. Please try again.'); }
                finally { saving.current = false; setBusy(false); }
              }} />
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            </View>
          </> : panel === 'history' ? <>
            <View style={styles.row}><Text style={styles.title}>History</Text><Action label="Back" secondary onPress={goBack} /></View>
            <View style={styles.card}>
              {!savedMonths.length && <Text style={styles.body}>Your saved months will appear here.</Text>}
              {savedMonths.map(key => <Action key={key} label={formatMonth(key)} secondary onPress={() => { setHistoryMonth(key); show('historyMonth'); }} />)}
            </View>
          </> : panel === 'historyMonth' ? <>
            <View style={styles.row}><Text style={styles.title}>{formatMonth(historyMonth)}</Text><Action label="Back to history" secondary onPress={() => show('history')} /></View>
            <View style={styles.card}>
              <Text style={styles.heading}>Expense calendar</Text>
              <View style={styles.calendar}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <View key={day} style={styles.calendarCell}><Text style={styles.small}>{day}</Text></View>)}
                {calendarDates(historyMonth).map((key, index) => {
                  if (!key) return <View key={index} style={styles.calendarCell} />;
                  const hasExpenses = ledger.expenses.some(item => item.date === key);
                  return <Pressable key={key} accessibilityRole="button" accessibilityLabel={key + (hasExpenses ? ', has expenses' : '')}
                    style={[styles.calendarCell, hasExpenses && styles.calendarActive]} onPress={() => { setHistoryDate(key); show('historyDate'); }}>
                    <Text style={styles.label}>{Number(key.slice(-2))}</Text>
                  </Pressable>;
                })}
              </View>
            </View>
            <MonthComparison ledger={ledger} month={historyMonth} />
          </> : panel === 'historyDate' ? <>
            <View style={styles.row}><Text style={styles.title}>{formatDate(historyDate)}</Text><Action label="Back to calendar" secondary onPress={() => show('historyMonth')} /></View>
            <ExpenseGroups items={ledger.expenses.filter(item => item.date === historyDate)} ledger={ledger} />
          </> : panel === 'categoryDetail' ? <>
            <View style={styles.row}><Text style={styles.title}>{detailCategory ?? 'Transactions'}</Text><Action label="Dashboard" secondary onPress={() => show('overview')} /></View>
            <View style={styles.card}>
              <View style={styles.buttons}>{(['Daily', 'Weekly', 'Monthly'] as const).map(value =>
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: period === value }} onPress={() => setPeriod(value)}
                  style={[styles.chip, period === value && styles.selected]}><Text style={styles.label}>{value}</Text></Pressable>
              )}</View>
              <Field label="Date (YYYY-MM-DD)" value={filterDate} onChange={setFilterDate} />
              {validDate(filterDate) && <Text style={styles.body}>{periodLabel(filterDate, period)}</Text>}
            </View>
            {validDate(filterDate) ? <ExpenseGroups ledger={ledger} items={ledger.expenses.filter(item =>
              (detailCategory === null || item.category === detailCategory) && inPeriod(item.date, filterDate, period))} /> :
              <Text style={styles.body}>Enter a valid date to see expenses.</Text>}
          </> : panel === 'goals' ? <>
            <View style={styles.row}><Text style={styles.title}>Goals</Text><Action label="Dashboard" secondary onPress={() => show('overview')} /></View>
            <Action label="+ Add goal" onPress={() => openGoal()} />
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
            {!ledger.goals?.length && <Text style={styles.body}>Set a savings target for something you want to buy.</Text>}
            {ledger.goals?.map(item => {
              const deposits = item.deposits ?? [];
              const totalSaved = item.saved + deposits.reduce((sum, entry) => sum + entry.amount, 0);
              const monthSaved = deposits.filter(entry => entry.month === month).reduce((sum, entry) => sum + entry.amount, 0);
              const depositMonths = [...new Set(deposits.map(entry => entry.month))].sort().reverse();
              return <View key={item.id} style={styles.card}>
                <Text style={styles.heading}>{item.name}</Text>
                <Text style={styles.body}>{money(totalSaved)} saved of {money(item.target)}</Text>
                <Progress ratio={totalSaved / item.target} color={colors.accent} motion={motion} label={item.name + ' savings progress'} />
                <Text style={styles.body}>{totalSaved >= item.target ? 'Goal reached' : money(item.target - totalSaved) + ' left to save'}</Text>
                {!!item.monthlyTarget && <>
                  <Text style={styles.label}>{monthLabel} · {money(monthSaved)} of {money(item.monthlyTarget)}</Text>
                  <Progress ratio={monthSaved / item.monthlyTarget} color={colors.accent} motion={motion} label={item.name + ' monthly savings progress'} />
                </>}
                <View style={styles.buttons}>
                  <Action label="Record deposit" onPress={() => openDeposit(item)} />
                  <Action label={'Edit ' + item.name} secondary onPress={() => openGoal(item)} />
                </View>
                {depositMonths.length > 0 && <Text style={styles.label}>Deposit history</Text>}
                {depositMonths.map(key => <View key={key} style={styles.row}>
                  <Text style={styles.body}>{formatMonth(key)}</Text>
                  <Text style={styles.label}>{money(deposits.filter(entry => entry.month === key).reduce((sum, entry) => sum + entry.amount, 0))}</Text>
                </View>)}
              </View>;
            })}
          </> : panel === 'depositForm' ? <>
            <View style={styles.row}><Text style={styles.title}>Record deposit</Text><Action label="Cancel" secondary disabled={busy} onPress={() => show('goals')} /></View>
            <View style={styles.card}>
              <Text style={styles.heading}>{goal?.name}</Text>
              <Field label="Month (YYYY-MM)" value={depositMonth} onChange={setDepositMonth} />
              <Field label="Deposit amount (₹)" value={depositAmount} onChange={setDepositAmount} numeric />
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <Action label="Save deposit" disabled={busy} onPress={saveDeposit} />
            </View>
          </> : panel === 'goalForm' ? <>
            <View style={styles.row}><Text style={styles.title}>{goal ? 'Edit goal' : 'Add goal'}</Text><Action label="Cancel" secondary disabled={busy} onPress={() => show('goals')} /></View>
            <View style={styles.card}>
              <Field label="Goal name" value={goalName} onChange={setGoalName} placeholder="e.g. New phone" />
              <Field label="Target amount (₹)" value={goalTarget} onChange={setGoalTarget} numeric />
              <Field label="Monthly savings target (₹)" value={goalMonthlyTarget} onChange={setGoalMonthlyTarget} numeric />
              <Field label="Starting savings (₹)" value={goalSaved} onChange={setGoalSaved} numeric />
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <Action label="Save goal" disabled={busy} onPress={saveGoal} />
            </View>
          </> : panel === 'emoji' ? <>
            <View style={styles.row}>
              <Text style={styles.title}>Category emojis</Text>
              <Action label="Cancel" secondary disabled={busy} onPress={() => show('overview')} />
            </View>
            <View style={styles.card}>
              <Text style={styles.label}>Choose a category</Text>
              <View style={styles.buttons}>{availableCategories.map(key =>
                <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: key === emojiCategory, disabled: busy }}
                  disabled={busy} onPress={() => selectEmojiCategory(key)} style={[styles.chip, key === emojiCategory && styles.selected]}>
                  <Text style={styles.label}>{key}</Text>
                </Pressable>
              )}</View>
              <Text style={styles.label}>Choose an emoji for {emojiCategory}</Text>
              <View style={styles.buttons}>{emojiChoices.map(choice =>
                <Pressable key={choice} accessibilityRole="radio" accessibilityState={{ checked: choice === emoji, disabled: busy }}
                  disabled={busy} onPress={() => setEmoji(choice)} style={[styles.chip, styles.emojiChip, choice === emoji && styles.selected]}>
                  <Text style={styles.emojiText}>{choice}</Text>
                </Pressable>
              )}</View>
              <View style={styles.primaryActions}>
                <View style={styles.mainAction}><Action label="Save emoji" disabled={busy} onPress={saveEmoji} /></View>
                <Action label="Clear selection" secondary disabled={busy || !emoji} onPress={() => setEmoji('')} />
              </View>
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            </View>
          </> : <>
            <View style={styles.row}>
              <Text style={styles.title}>{panel === 'plan' ? 'Monthly plan' : editing ? 'Edit expense' : 'Add expense'}</Text>
              <Action label="Cancel" secondary disabled={busy} onPress={() => show('overview')} />
            </View>
            <Text style={styles.body}>{monthLabel}</Text>
            <View style={styles.card}>
              {panel === 'plan' ? <>
                {previousPlan && <Action label="Copy last month’s budget" secondary disabled={busy} onPress={() => {
                  setBudget(inputMoney(previousPlan.budget));
                  setLimits(Object.fromEntries(orderedCategories(customCategories).map(key => [key, inputMoney(previousPlan.limits[key])])));
                  setError('');
                }} />}
                <Field label="Monthly income (₹)" value={income} onChange={setIncome} numeric />
                <Field label="Spending budget (₹)" value={budget} onChange={setBudget} numeric />
                <Text style={styles.heading}>Category limits</Text>
                {orderedCategories(customCategories).map(key => <Field key={key} label={key + ' limit (₹)'} value={limits[key] ?? ''}
                  onChange={value => setLimits(previous => ({ ...previous, [key]: value }))} numeric placeholder="Optional" />)}
                <Field label="New category name" value={categoryName} onChange={setCategoryName} placeholder="e.g. School fees" />
                <Action label="+ Add category" secondary disabled={!categoryName.trim() || busy} onPress={addCategory} />
              </> : <>
                <Field label="Amount (₹)" value={amount} onChange={setAmount} numeric />
                <Text style={styles.label}>Category</Text>
                <View style={styles.buttons}>{orderedCategories(customCategories).map(key => <Pressable key={key} accessibilityRole="button"
                  accessibilityState={{ selected: key === category }} onPress={() => setCategory(key)}
                  style={[styles.chip, key === category && styles.selected]}>
                  <Text style={styles.label}>{visible.categoryEmojis?.[key] ? visible.categoryEmojis[key] + ' ' : ''}{key}</Text>
                </Pressable>)}</View>
                <Field label="New category name" value={categoryName} onChange={setCategoryName} placeholder="e.g. School fees" />
                <Action label="+ Add category" secondary disabled={!categoryName.trim() || busy} onPress={addCategory} />
                <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} />
                <Field label="Note" value={note} onChange={setNote} placeholder="Optional" />
              </>}
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <Action label={busy ? 'Saving…' : panel === 'plan' ? 'Save monthly plan' : 'Save expense'}
                disabled={busy} onPress={panel === 'plan' ? savePlan : saveExpense} />
            </View>
          </>}
          </Animated.View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

function calendarDates(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  const offset = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, monthNumber, 0).getDate();
  return Array.from({ length: offset + days }, (_, index) =>
    index < offset ? '' : month + '-' + String(index - offset + 1).padStart(2, '0'));
}

function formatDate(date: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function weekBounds(date: string) {
  const start = new Date(date + 'T12:00:00');
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return [localDate(start), localDate(end)] as const;
}

function inPeriod(date: string, anchor: string, period: 'Daily' | 'Weekly' | 'Monthly') {
  if (period === 'Daily') return date === anchor;
  if (period === 'Monthly') return date.slice(0, 7) === anchor.slice(0, 7);
  const [start, end] = weekBounds(anchor);
  return date >= start && date <= end;
}

function periodLabel(date: string, period: 'Daily' | 'Weekly' | 'Monthly') {
  if (period === 'Daily') return formatDate(date);
  if (period === 'Monthly') return formatMonth(date.slice(0, 7));
  return weekBounds(date).map(formatDate).join(' – ');
}

function ExpenseGroups({ items, ledger }: { items: Expense[]; ledger: Ledger }) {
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  return <View style={styles.card}>
    <View style={styles.row}><Text style={styles.heading}>Total spent</Text><Text style={styles.label}>{money(total)}</Text></View>
    {!items.length && <Text style={styles.body}>No expenses in this period.</Text>}
    {orderedCategories(ledger.customCategories).map(key => {
      const entries = items.filter(item => item.category === key).sort((left, right) => right.date.localeCompare(left.date));
      if (!entries.length) return null;
      return <View key={key} style={styles.category}>
        <View style={styles.row}><Text style={styles.heading}>{ledger.categoryEmojis?.[key]} {key}</Text>
          <Text style={styles.label}>{money(entries.reduce((sum, item) => sum + item.amount, 0))}</Text></View>
        {entries.map(item => <View key={item.id} style={[styles.row, styles.expense]}>
          <View style={styles.expenseDescription}><Text style={styles.label}>{item.note || key}</Text><Text style={styles.small}>{formatDate(item.date)}</Text></View>
          <Text style={styles.label}>{money(item.amount)}</Text>
        </View>)}
      </View>;
    })}
  </View>;
}

function MonthComparison({ ledger, month }: { ledger: Ledger; month: string }) {
  const rows = [moveMonth(month, -1), month].map(key => {
    const plan = ledger.plans[key];
    const expenses = ledger.expenses.filter(item => item.date.startsWith(key + '-'));
    const spent = expenses.reduce((sum, item) => sum + item.amount, 0);
    return { key, spent, balance: plan ? plan.income - spent : null, hasData: !!plan || expenses.length > 0 };
  });
  const scale = Math.max(1, ...rows.flatMap(row => [row.spent, Math.abs(row.balance ?? 0)]));
  return <View style={styles.card}>
    <Text style={styles.heading}>Monthly comparison</Text>
    {rows.map(row => <View key={row.key} style={styles.category}>
      <Text style={styles.label}>{formatMonth(row.key)}</Text>
      {row.hasData ? <>
        <Text style={styles.body}>Spent · {money(row.spent)}</Text>
        <Progress ratio={row.spent / scale} color={colors.accent} motion={false} label={formatMonth(row.key) + ' expenses'} />
        <Text style={styles.body}>{row.balance === null ? 'Income unavailable' :
          (row.balance < 0 ? 'Over income · ' : 'Income left · ') + money(Math.abs(row.balance))}</Text>
        {row.balance !== null && <Progress ratio={Math.abs(row.balance) / scale} color={row.balance < 0 ? colors.red : '#b971a0'} motion={false}
          label={formatMonth(row.key) + (row.balance < 0 ? ' over income' : ' income left')} />}
      </> : <Text style={styles.body}>No recorded data.</Text>}
    </View>)}
  </View>;
}

function formatMonth(month: string) {
  return new Date(month + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function AccountGate() {
  const [account, setAccount] = useState<Account | null>();
  const [signedIn, setSignedIn] = useState(false);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    getAccount().then(async saved => {
      const active = saved ? await hasSession(saved) : false;
      setSignedIn(active);
      setUsername(saved?.username ?? '');
      setAccount(saved);
    }).catch(() => setError('Could not open secure storage. Reopen Monthwise to retry.'));
  }, []);

  async function submit() {
    if (submitting.current || account === undefined) return;
    const handle = username.trim().toLowerCase();
    if (!account && (!name.trim() || name.trim().length > 60 || !/^[a-z0-9_.-]{3,30}$/.test(handle) || password.length < 8 || password.length > 128)) {
      setError('Enter a display name, a username of 3–30 letters, digits, dots, underscores or hyphens, and a password of 8–128 characters.');
      return;
    }
    if (account && (!handle || !password || password.length > 128)) {
      setError('Enter your username and password.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const authenticated = account ?? await createAccount(name.trim(), handle, password);
      if (account && !await verifyAccount(account, handle, password)) {
        setError('Username or password is incorrect.');
        return;
      }
      setAccount(authenticated);
      await rememberSession(authenticated);
      setPassword('');
      setSignedIn(true);
    } catch { setError('Could not complete sign-in. Please try again.'); }
    finally { submitting.current = false; setBusy(false); }
  }

  if (signedIn && account) {
    return <Dashboard account={account} onUpdate={setAccount} onLogout={async () => { await clearSession(); setPassword(''); setSignedIn(false); }} />;
  }

  return <SafeAreaView style={styles.screen}>
    <Text accessible={false} importantForAccessibility="no" pointerEvents="none" style={styles.authWatermark}>₹</Text>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.scroll, styles.authScroll]}>
        <View style={styles.authContent}>
          <View style={styles.authBrand}><Text style={styles.authLogo}>₹</Text><Text style={styles.title}>Monthwise</Text></View>
          {account === undefined ? <Text style={styles.body}>{error || 'Opening Monthwise…'}</Text> :
            <View style={[styles.card, styles.authCard]}>
              <Text style={styles.heading}>{account ? 'Log in' : 'Create your profile'}</Text>
              {!account && <Field label="Display name" value={name} onChange={setName} />}
              <Text style={styles.label}>Username</Text>
              <TextInput accessibilityLabel="Username" style={[styles.input, styles.authInput]} autoCapitalize="none" autoCorrect={false}
                maxLength={30} value={username} onChangeText={setUsername} />
              {!account && <Text style={styles.small}>3–30 letters or digits. . _ - allowed.</Text>}
              <Text style={styles.label}>Password</Text>
              <TextInput accessibilityLabel="Password" style={[styles.input, styles.authInput]} secureTextEntry autoCapitalize="none"
                maxLength={128} value={password} onChangeText={setPassword} />
              {!account && <Text style={styles.small}>8–128 characters.</Text>}
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              <Action label={busy ? 'Please wait…' : account ? 'Log in' : 'Create profile'} disabled={busy} onPress={submit} />
            </View>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><AccountGate /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  authScroll: { paddingTop: 24 },
  authContent: { width: '100%', maxWidth: 410, alignSelf: 'center', gap: 12 },
  authBrand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  authLogo: { color: colors.accent, backgroundColor: colors.blush, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4, fontSize: 26, fontWeight: '800' },
  authCard: { gap: 7, padding: 14, backgroundColor: '#fffafc' },
  authInput: { minHeight: 44, paddingVertical: 6 },
  authWatermark: { position: 'absolute', right: -18, bottom: -82, color: '#f8dbe8', fontSize: 330, fontWeight: '800' },
  menuTrigger: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.blush },
  menuDots: { color: colors.ink, fontSize: 26, fontWeight: '700' },
  menuOverlay: { flex: 1, alignItems: 'flex-end', paddingHorizontal: 18, backgroundColor: '#41253822' },
  menuCard: { width: 186, marginTop: 52, borderRadius: 16, backgroundColor: '#fffafc', borderColor: colors.border, borderWidth: 1, padding: 5, elevation: 5 },
  menuItem: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 13 },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: { width: '14.28%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  calendarActive: { backgroundColor: colors.blush },
  screen: { flex: 1, backgroundColor: colors.paper },
  fill: { flex: 1 },
  scroll: { paddingHorizontal: 18, paddingTop: 20, paddingBottom: 44 },
  content: { width: '100%', maxWidth: 880, alignSelf: 'center', gap: 18 },
  panel: { gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  header: { marginBottom: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.dark },
  logoText: { color: colors.blush, fontWeight: '800', fontSize: 19 },
  name: { fontSize: 19, fontWeight: '800', color: colors.ink },
  title: { flexShrink: 1, fontSize: 28, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
  heading: { fontSize: 19, fontWeight: '800', color: colors.ink },
  body: { color: colors.muted, fontSize: 16, lineHeight: 23 },
  label: { fontSize: 14, fontWeight: '700', color: colors.ink },
  small: { fontSize: 12, color: colors.muted },
  hero: { backgroundColor: '#f8c9e0', borderRadius: 28, padding: 22, gap: 8, overflow: 'hidden' },
  halo: { position: 'absolute', top: -95, right: -64, width: 245, height: 245, borderRadius: 123, borderWidth: 24, borderColor: '#f3b7d5' },
  innerHalo: { top: -72, right: -41, width: 199, height: 199, borderRadius: 100, borderWidth: 10, borderColor: '#f5c1da' },
  heroUsage: { gap: 7, marginTop: 7 },
  heroLabel: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  heroAmount: { color: colors.ink, fontSize: 46, letterSpacing: -1.8, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroDetails: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 9, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#dca5bf' },
  metric: { flexGrow: 1, minWidth: 70, gap: 3 },
  metricAmount: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  notice: { color: colors.accent, backgroundColor: colors.blush, padding: 12, borderRadius: 12, fontSize: 14, fontWeight: '700' },
  buttons: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  primaryActions: { flexDirection: 'row', gap: 10 },
  mainAction: { flex: 1 },
  arrow: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 26, color: colors.ink, lineHeight: 30 },
  action: { minHeight: 48, borderRadius: 14, paddingHorizontal: 15, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.accent },
  secondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  actionText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  secondaryText: { color: colors.ink },
  faded: { opacity: 0.65 },
  card: { backgroundColor: '#fff', borderRadius: 22, padding: 17, gap: 15, borderWidth: 1, borderColor: colors.border },
  summaryCards: { gap: 14 },
  summaryColumns: { flexDirection: 'row', alignItems: 'flex-start' },
  summaryCard: { flex: 1, minWidth: 0 },
  category: { gap: 5 },
  categoryName: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexShrink: 1 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  track: { height: 7, backgroundColor: colors.paper, borderRadius: 5, overflow: 'hidden' },
  emojiTrack: { overflow: 'visible', marginHorizontal: 13, marginVertical: 9 },
  progressMarker: { position: 'absolute', right: -13, top: -10, width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  progressEmoji: { fontSize: 22, lineHeight: 26 },
  heroTrack: { backgroundColor: '#dca5bf' },
  progress: { height: '100%', borderRadius: 5 },
  expense: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 9, minHeight: 48 },
  expensePressed: { backgroundColor: colors.paper },
  expenseIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  expenseInitial: { color: colors.accent, fontWeight: '800' },
  expenseDescription: { flex: 1, gap: 4 },
  field: { gap: 6 },
  input: { color: colors.ink, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, padding: 11, minHeight: 46, borderRadius: 11, fontSize: 16 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 44, paddingHorizontal: 11, justifyContent: 'center' },
  selected: { backgroundColor: colors.blush, borderColor: colors.accent },
  emojiChip: { width: 48, alignItems: 'center', paddingHorizontal: 0 },
  emojiText: { fontSize: 23 },
  error: { color: colors.red, fontWeight: '700' },
});
