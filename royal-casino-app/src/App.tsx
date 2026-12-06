import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, signInPlayer } from './lib/supabase'
import './App.css'

type Page = 'home' | 'games' | 'roulette' | 'blackjack' | 'dice' | 'shop' | 'vip' | 'profile' | 'tasks' | 'free' | 'leaderboard' | 'admin'
type LeaderboardPlayer = { user_id: string; player_name: string | null; avatar: string | null; balance: number }
type Bet = { kind: 'red' | 'black' | 'even' | 'odd' | 'low' | 'high' | 'number'; value?: number; amount: number }
type Slot = 'frame' | 'avatar' | 'winEffect' | 'table'
type ShopItem = { id: number; name: string; description: string; price: number; icon: string; slot: Slot; owned?: boolean }
type ActivityItem = { id: number; text: string; date: string }
type LevelReward = { level: number; title: string; icon: string }
type Stats = { rounds: number; wins: number; losses: number; draws: number; roulette: number; blackjack: number; dice: number }
type Task = { id: string; title: string; description: string; target: number; progress: number; rc: number; xp: number; claimed: boolean }
type Equipment = Partial<Record<Slot, number>>

const levelRewards: LevelReward[] = [
  { level: 5, title: 'Новичок клуба', icon: '🎖️' },
  { level: 10, title: 'Знаток клуба', icon: '💠' },
  { level: 20, title: 'Мастер клуба', icon: '🏅' },
  { level: 30, title: 'Эксперт клуба', icon: '🌟' },
  { level: 40, title: 'Легенда клуба', icon: '🏆' },
  { level: 50, title: 'Королевская легенда', icon: '👑' },
]
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
const initialShop: ShopItem[] = [
  { id: 1, name: 'Золотая рамка', description: 'Золотое оформление профиля', price: 500, icon: '👑', slot: 'frame' },
  { id: 2, name: 'Неоновый аватар', description: 'Яркий стиль для королевского игрока', price: 350, icon: '💎', slot: 'avatar' },
  { id: 3, name: 'Эффект победы', description: 'Особое оформление побед', price: 700, icon: '✨', slot: 'winEffect' },
  { id: 4, name: 'VIP-стол', description: 'Эксклюзивное оформление игрового стола', price: 1200, icon: '🎴', slot: 'table' },
]
const avatars = ['♛', '👑', '🦁', '🐯', '🐺', '🦊', '🐉', '💎', '🎩', '🃏']
const emptyStats: Stats = { rounds: 0, wins: 0, losses: 0, draws: 0, roulette: 0, blackjack: 0, dice: 0 }
const taskTemplates = [
  { id: 'play3', title: 'Первый азарт', description: 'Сыграй 3 раунда в любых играх', target: 3, rc: 100, xp: 15, key: 'rounds' as const },
  { id: 'win2', title: 'Полоса удачи', description: 'Одержи 2 победы', target: 2, rc: 150, xp: 20, key: 'wins' as const },
  { id: 'roulette1', title: 'Испытай колесо', description: 'Сыграй 1 раунд в рулетку', target: 1, rc: 75, xp: 12, key: 'roulette' as const },
]

function readNumber(key: string, fallback: number) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return fallback
    const value = Number(raw)
    return Number.isFinite(value) && value >= 0 ? value : fallback
  } catch { return fallback }
}
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch { return fallback }
}
function todayKey() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function makeTasks(): Task[] {
  return taskTemplates.map(t => ({ id: t.id, title: t.title, description: t.description, target: t.target, progress: 0, rc: t.rc, xp: t.xp, claimed: false }))
}

export default function App() {
  const [page, setPage] = useState<Page>('home')
  const [balance, setBalance] = useState(() => readNumber('royal_balance', 1000))
  const [dailyBonusDate, setDailyBonusDate] = useState(() => { try { return localStorage.getItem('royal_daily_bonus_date') || '' } catch { return '' } })
  const [wheelDate, setWheelDate] = useState(() => { try { return localStorage.getItem('royal_wheel_date') || '' } catch { return '' } })
  const [clickerDate, setClickerDate] = useState(() => { try { return localStorage.getItem('royal_clicker_date') || '' } catch { return '' } })
  const [clickerCount, setClickerCount] = useState(() => readNumber('royal_clicker_count', 0))
  const [emergencyDate, setEmergencyDate] = useState(() => { try { return localStorage.getItem('royal_emergency_date') || '' } catch { return '' } })
  const today = todayKey()
  const clicksToday = clickerDate === today ? clickerCount : 0
  const [level, setLevel] = useState(() => Math.min(50, Math.max(1, readNumber('royal_level', 1))))
  const [xp, setXp] = useState(() => readNumber('royal_xp', 0))
  const [levelNotice, setLevelNotice] = useState<LevelReward | null>(null)
  const [legacyVip] = useState(() => { try { return localStorage.getItem('royal_vip') === 'true' } catch { return false } })
  const [shop, setShop] = useState<ShopItem[]>(() => {
    const saved = readJson<ShopItem[] | null>('royal_shop', null)
    if (!saved) return initialShop
    return initialShop.map(base => ({ ...base, ...saved.find(x => x.id === base.id), slot: base.slot }))
  })
  const [history, setHistory] = useState<number[]>(() => readJson<number[]>('royal_roulette_history', []))
  const [activity, setActivity] = useState<ActivityItem[]>(() => readJson<ActivityItem[]>('royal_activity', []))
  const [stats, setStats] = useState<Stats>(() => ({ ...emptyStats, ...readJson<Partial<Stats>>('royal_stats', {}) }))
  const [playerName, setPlayerName] = useState(() => {
    try { return localStorage.getItem('royal_player_name') || 'Королевский игрок' } catch { return 'Королевский игрок' }
  })
  const [avatar, setAvatar] = useState(() => {
    try { return localStorage.getItem('royal_avatar') || '♛' } catch { return '♛' }
  })
  const [cloudUserId, setCloudUserId] = useState<string | null>(null)
  const [cloudReady, setCloudReady] = useState(false)
  const [cloudSyncStatus, setCloudSyncStatus] = useState('Подключение к облаку…')
  const [leaderboard, setLeaderboard] = useState<LeaderboardPlayer[]>([])
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)
  const [leaderboardError, setLeaderboardError] = useState('')
  const [leaderboardRefreshKey, setLeaderboardRefreshKey] = useState(0)
  const [adminAuthorized, setAdminAuthorized] = useState(false)
  const [adminCheckDone, setAdminCheckDone] = useState(false)
  const [adminBusy, setAdminBusy] = useState(false)
  const [adminMessage, setAdminMessage] = useState('')
  const [adminPlayers, setAdminPlayers] = useState<LeaderboardPlayer[]>([])
  const [adminSearch, setAdminSearch] = useState('')
  const [adminTargetUserId, setAdminTargetUserId] = useState('')
  const [adminAmount, setAdminAmount] = useState(100)
  const [adminReason, setAdminReason] = useState('Корректировка виртуального баланса')
  const [equipment, setEquipment] = useState<Equipment>(() => readJson<Equipment>('royal_equipment', {}))
  const [taskDate, setTaskDate] = useState(() => {
    try { return localStorage.getItem('royal_tasks_date') || todayKey() } catch { return todayKey() }
  })
  const [tasks, setTasks] = useState<Task[]>(() => readJson<Task[]>('royal_tasks', []))
  const deckRef = useRef<string[]>([])
  const [rouletteBet, setRouletteBet] = useState<Bet>({ kind: 'red', amount: 50 })
  const [rouletteResult, setRouletteResult] = useState<number | null>(null)
  const [rouletteMessage, setRouletteMessage] = useState('Выбери ставку и нажми «Крутить»')
  const [blackCards, setBlackCards] = useState<string[]>([])
  const [dealerCards, setDealerCards] = useState<string[]>([])
  const [blackState, setBlackState] = useState<'idle' | 'playing' | 'done'>('idle')
  const [blackMessage, setBlackMessage] = useState('Сделай ставку и начни игру')
  const [blackBet, setBlackBet] = useState(50)
  const [diceBet, setDiceBet] = useState(50)
  const [diceGuess, setDiceGuess] = useState<'high' | 'low'>('high')
  const [diceResult, setDiceResult] = useState<number | null>(null)
  const [diceMessage, setDiceMessage] = useState('Угадай: сумма двух костей будет больше или меньше 7?')

  useEffect(() => { localStorage.setItem('royal_balance', String(balance)) }, [balance])
  useEffect(() => { localStorage.setItem('royal_daily_bonus_date', dailyBonusDate) }, [dailyBonusDate])
  useEffect(() => { localStorage.setItem('royal_wheel_date', wheelDate) }, [wheelDate])
  useEffect(() => { localStorage.setItem('royal_clicker_date', clickerDate) }, [clickerDate])
  useEffect(() => { localStorage.setItem('royal_clicker_count', String(clickerCount)) }, [clickerCount])
  useEffect(() => { localStorage.setItem('royal_emergency_date', emergencyDate) }, [emergencyDate])
  useEffect(() => { localStorage.setItem('royal_level', String(level)) }, [level])
  useEffect(() => { localStorage.setItem('royal_xp', String(xp)) }, [xp])
  useEffect(() => { localStorage.setItem('royal_vip', String(legacyVip)) }, [legacyVip])
  useEffect(() => { localStorage.setItem('royal_shop', JSON.stringify(shop)) }, [shop])
  useEffect(() => { localStorage.setItem('royal_activity', JSON.stringify(activity)) }, [activity])
  useEffect(() => { localStorage.setItem('royal_roulette_history', JSON.stringify(history)) }, [history])
  useEffect(() => { localStorage.setItem('royal_stats', JSON.stringify(stats)) }, [stats])
  useEffect(() => { localStorage.setItem('royal_player_name', playerName) }, [playerName])
  useEffect(() => { localStorage.setItem('royal_avatar', avatar) }, [avatar])
  useEffect(() => { localStorage.setItem('royal_equipment', JSON.stringify(equipment)) }, [equipment])
  useEffect(() => { localStorage.setItem('royal_tasks', JSON.stringify(tasks)) }, [tasks])
  useEffect(() => { localStorage.setItem('royal_tasks_date', taskDate) }, [taskDate])

  // Авторизация и загрузка облачного профиля. Существующую запись не дублируем.
  useEffect(() => {
    let cancelled = false

    const initializeCloudProfile = async () => {
      try {
        const user = await signInPlayer()
        if (!user?.id) throw new Error('Supabase не вернул идентификатор игрока')

        const localBalanceExists = (() => {
          try { return localStorage.getItem('royal_balance') !== null } catch { return false }
        })()
        const localBalance = readNumber('royal_balance', 1000)
        const localName = (() => {
          try { return localStorage.getItem('royal_player_name') || 'Королевский игрок' } catch { return 'Королевский игрок' }
        })()
        const localAvatar = (() => {
          try { return localStorage.getItem('royal_avatar') || '♛' } catch { return '♛' }
        })()

        const fetchProfile = () => supabase
          .from('players')
          .select('id, user_id, player_name, avatar, balance')
          .eq('user_id', user.id)
          .maybeSingle()

        let { data: profile, error: profileError } = await fetchProfile()
        if (profileError) throw profileError

        if (!profile) {
          const { data: created, error: createError } = await supabase
            .from('players')
            .insert({
              user_id: user.id,
              player_name: localName,
              avatar: localAvatar,
              balance: localBalance,
            })
            .select('id, user_id, player_name, avatar, balance')
            .single()

          if (createError) {
            // Если параллельная вкладка успела создать профиль, перечитываем его.
            const retry = await fetchProfile()
            if (retry.error || !retry.data) throw createError
            profile = retry.data
          } else {
            profile = created
          }
        }

        if (cancelled || !profile) return

        const cloudBalance = Math.max(0, Number(profile.balance) || 0)
        // Не теряем сохранённые локально RC при первом связывании:
        // если локального ключа ещё нет, считаем облачный баланс главным.
        const reconciledBalance = localBalanceExists
          ? Math.max(cloudBalance, localBalance)
          : cloudBalance

        setPlayerName(profile.player_name || localName)
        setAvatar(profile.avatar || localAvatar)
        setBalance(reconciledBalance)
        setCloudUserId(user.id)
        setCloudReady(true)
        setCloudSyncStatus('Облако подключено')
      } catch (error) {
        console.error('ROYAL CASINO: ошибка подключения Supabase', error)
        if (!cancelled) {
          setCloudSyncStatus('Облачная синхронизация недоступна')
        }
      }
    }

    void initializeCloudProfile()
    return () => { cancelled = true }
  }, [])

  // Загружаем общий рейтинг из уже существующей таблицы Supabase.
  useEffect(() => {
    if (page !== 'leaderboard') return
    let cancelled = false
    const loadLeaderboard = async () => {
      setLeaderboardLoading(true)
      setLeaderboardError('')
      try {
        const { data, error } = await supabase
          .from('players')
          .select('user_id, player_name, avatar, balance')
          .order('balance', { ascending: false })
          .limit(100)
        if (error) throw error
        if (!cancelled) setLeaderboard((data || []) as LeaderboardPlayer[])
      } catch (e) {
        console.error('ROYAL CASINO leaderboard:', e)
        if (!cancelled) setLeaderboardError('Не удалось загрузить рейтинг. Проверьте SELECT-политику RLS для таблицы players.')
      } finally {
        if (!cancelled) setLeaderboardLoading(false)
      }
    }
    void loadLeaderboard()
    return () => { cancelled = true }
  }, [page, leaderboardRefreshKey])

  // Admin authorization is checked by the Supabase Edge Function; never trust a client-side flag.
  useEffect(() => {
    let cancelled = false
    const checkAdmin = async () => {
      try {
        const { data, error } = await supabase.functions.invoke('royal-admin', { body: { action: 'check' } })
        if (error) throw error
        if (!cancelled) setAdminAuthorized(data?.isAdmin === true)
      } catch (e) {
        console.info('ROYAL CASINO: admin endpoint not configured yet', e)
        if (!cancelled) setAdminAuthorized(false)
      } finally { if (!cancelled) setAdminCheckDone(true) }
    }
    void checkAdmin()
    return () => { cancelled = true }
  }, [cloudUserId])

  const adminLoadPlayers = async () => {
    setAdminBusy(true); setAdminMessage('')
    try {
      const { data, error } = await supabase.functions.invoke('royal-admin', { body: { action: 'list_players', search: adminSearch.trim() } })
      if (error) throw error
      if (data?.ok !== true || !Array.isArray(data.players)) throw new Error(data?.message || 'No player list')
      setAdminPlayers(data.players as LeaderboardPlayer[])
      setAdminMessage(`Загружено игроков: ${data.players.length}`)
    } catch (e) {
      console.error('ROYAL CASINO admin list:', e)
      setAdminMessage('Список недоступен. Сначала настройте и разверните защищённую Edge Function royal-admin в Supabase.')
    } finally { setAdminBusy(false) }
  }

  const adminAdjustBalance = async () => {
    const delta = Math.trunc(Number(adminAmount))
    if (!adminTargetUserId.trim() || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000000) {
      setAdminMessage('Укажите user_id и целое изменение от -1 000 000 до 1 000 000 RC, не равное нулю.'); return
    }
    if (!adminReason.trim()) { setAdminMessage('Добавьте причину операции для аудита.'); return }
    setAdminBusy(true); setAdminMessage('')
    try {
      const { data, error } = await supabase.functions.invoke('royal-admin', { body: { action: 'adjust_balance', user_id: adminTargetUserId.trim(), delta, reason: adminReason.trim().slice(0, 200) } })
      if (error) throw error
      if (data?.ok !== true) throw new Error(data?.message || 'Operation rejected')
      setAdminMessage(`Баланс изменён. Новый баланс: ${Number(data.balance).toLocaleString('ru-RU')} RC`)
      await adminLoadPlayers()
    } catch (e) {
      console.error('ROYAL CASINO admin balance:', e)
      setAdminMessage('Операция не выполнена. Сервер обязан проверять права и журналировать изменение.')
    } finally { setAdminBusy(false) }
  }

  // Синхронизируем только собственный профиль текущего пользователя.
  // Обновление отложено, чтобы несколько быстрых изменений объединялись.
  useEffect(() => {
    if (!cloudReady || !cloudUserId) return

    const timer = window.setTimeout(async () => {
      try {
        const { error } = await supabase
          .from('players')
          .update({
            player_name: (playerName.trim() || 'Королевский игрок').slice(0, 24),
            avatar,
            balance: Math.max(0, Math.floor(balance)),
          })
          .eq('user_id', cloudUserId)

        if (error) throw error
        setCloudSyncStatus('Облако подключено')
      } catch (error) {
        console.error('ROYAL CASINO: не удалось синхронизировать профиль', error)
        setCloudSyncStatus('Ошибка синхронизации')
      }
    }, 350)

    return () => window.clearTimeout(timer)
  }, [balance, playerName, avatar, cloudReady, cloudUserId])

  useEffect(() => {
    const today = todayKey()
    if (taskDate !== today) {
      setTaskDate(today)
      setTasks(makeTasks())
    } else if (!tasks.length) {
      setTasks(makeTasks())
    }
  }, []) // Daily tasks are initialized once on app start.

  const addActivity = (text: string) => {
    const entry: ActivityItem = { id: Date.now() + Math.random(), text, date: new Date().toLocaleString('ru-RU') }
    setActivity(items => [entry, ...items].slice(0, 50))
  }
  const addXp = (amount: number) => {
    if (!Number.isFinite(amount) || amount <= 0 || level >= 50) return
    let remaining = xp + amount
    let nextLevel = level
    while (remaining >= nextLevel * 100 && nextLevel < 50) {
      remaining -= nextLevel * 100
      nextLevel += 1
    }
    setLevel(nextLevel)
    setXp(nextLevel >= 50 ? 0 : remaining)
    if (nextLevel > level) {
      addActivity(`Достигнут уровень ${nextLevel}`)
      const reward = levelRewards.filter(item => item.level > level && item.level <= nextLevel).pop()
      if (reward) setLevelNotice(reward)
    }
  }
  const recordRound = (game: 'roulette' | 'blackjack' | 'dice', result: 'win' | 'loss' | 'draw') => {
    setStats(s => ({ ...s, rounds: s.rounds + 1, wins: s.wins + (result === 'win' ? 1 : 0), losses: s.losses + (result === 'loss' ? 1 : 0), draws: s.draws + (result === 'draw' ? 1 : 0), [game]: s[game] + 1 }))
    setTasks(current => current.map(task => {
      const template = taskTemplates.find(t => t.id === task.id)
      if (!template || task.claimed) return task
      const next = Math.min(task.target, task.progress + (template.key === 'rounds' || (template.key === 'wins' && result === 'win') || (template.key === 'roulette' && game === 'roulette') ? 1 : 0))
      return { ...task, progress: next }
    }))
  }
  const currentReward = [...levelRewards].reverse().find(item => level >= item.level)
  const xpProgress = level >= 50 ? 100 : Math.min(100, (xp / (level * 100)) * 100)
  const vipTiers = [{ level: 1, name: 'Bronze', icon: '🥉' }, { level: 5, name: 'Silver', icon: '🥈' }, { level: 10, name: 'Gold', icon: '🥇' }, { level: 20, name: 'Platinum', icon: '💠' }, { level: 30, name: 'Diamond', icon: '💎' }, { level: 40, name: 'Royal', icon: '👑' }, { level: 50, name: 'Legend', icon: '🌟' }]
  const currentVip = [...vipTiers].reverse().find(t => level >= t.level) || vipTiers[0]
  const nextVip = vipTiers.find(t => t.level > level)
  const go = (next: Page) => setPage(next)
  const nav = (label: string, target: Page) => <button className={`nav-item ${page === target ? 'active' : ''}`} onClick={() => go(target)} key={target}>{label}</button>
  const format = (n: number) => `${Math.floor(n).toLocaleString('ru-RU')} RC`
  const validBet = (value: number) => Number.isFinite(value) && Number.isInteger(value) && value >= 10
  const rouletteColor = rouletteResult === null ? '' : rouletteResult === 0 ? 'green' : RED.has(rouletteResult) ? 'red' : 'black'
  const equippedItem = (slot: Slot) => shop.find(item => item.id === equipment[slot])
  const profileFrame = equipment.frame ? 'equipped-frame' : level >= 50 ? 'legend-frame' : level >= 20 ? 'master-frame' : ''
  const totalTaskRewards = useMemo(() => tasks.filter(t => t.claimed).length, [tasks])

  const spinRoulette = () => {
    const amount = rouletteBet.amount
    if (!validBet(amount)) { setRouletteMessage('Введи целую ставку не меньше 10 RC'); return }
    if (rouletteBet.kind === 'number' && (!Number.isInteger(rouletteBet.value) || (rouletteBet.value ?? -1) < 0 || (rouletteBet.value ?? 37) > 36)) { setRouletteMessage('Для ставки на число выбери значение от 0 до 36'); return }
    if (amount > balance) { setRouletteMessage('Недостаточно RC для этой ставки'); return }
    setBalance(v => v - amount)
    const result = Math.floor(Math.random() * 37)
    setRouletteResult(result)
    setHistory(h => [result, ...h].slice(0, 20))
    const color = result === 0 ? 'green' : RED.has(result) ? 'red' : 'black'
    const win = rouletteBet.kind === 'number' ? result === rouletteBet.value :
      rouletteBet.kind === 'red' ? color === 'red' : rouletteBet.kind === 'black' ? color === 'black' :
      rouletteBet.kind === 'even' ? result !== 0 && result % 2 === 0 : rouletteBet.kind === 'odd' ? result % 2 === 1 :
      rouletteBet.kind === 'low' ? result >= 1 && result <= 18 : result >= 19 && result <= 36
    if (win) {
      const payout = amount * (rouletteBet.kind === 'number' ? 36 : 2)
      setBalance(v => v + payout); setRouletteMessage(`Победа! Выпало ${result}. Начислено ${format(payout)}.`)
      addActivity(`Рулетка: выигрыш ${format(payout)} (число ${result})`); addXp(10); recordRound('roulette', 'win')
    } else {
      setRouletteMessage(`Не повезло. Выпало ${result}. Попробуй ещё раз!`)
      addActivity(`Рулетка: ставка ${format(amount)}, результат ${result}`); recordRound('roulette', 'loss')
    }
  }

  const cardValue = (card: string) => {
    const rank = card.slice(0, -1)
    if (rank === 'A') return 11
    if (['K', 'Q', 'J'].includes(rank)) return 10
    return Number(rank)
  }
  const handValue = (cards: string[]) => {
    let total = cards.reduce((sum, card) => sum + cardValue(card), 0)
    let aces = cards.filter(c => c.startsWith('A')).length
    while (total > 21 && aces > 0) { total -= 10; aces-- }
    return total
  }
  const createDeck = () => {
    const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
    const suits = ['♠', '♥', '♦', '♣']
    const deck = ranks.flatMap(rank => suits.map(suit => `${rank}${suit}`))
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
    return deck
  }
  const drawCard = () => deckRef.current.pop() ?? '2♠'
  const finishBlackjack = (player: string[], dealer: string[], amount: number) => {
    const d = [...dealer]
    while (handValue(d) < 17) d.push(drawCard())
    const p = handValue(player), dv = handValue(d)
    setDealerCards(d); setBlackState('done')
    if (p > 21) { setBlackMessage(`Перебор! У тебя ${p}, у дилера ${dv}. Ставка проиграна.`); addActivity(`Blackjack: проигрыш ${format(amount)}`); recordRound('blackjack', 'loss') }
    else if (dv > 21 || p > dv) { setBalance(v => v + amount * 2); setBlackMessage(`Победа! ${p} против ${dv}. Выплата ${format(amount * 2)}.`); addActivity(`Blackjack: выигрыш ${format(amount * 2)}`); addXp(12); recordRound('blackjack', 'win') }
    else if (p === dv) { setBalance(v => v + amount); setBlackMessage(`Ничья! ${p} против ${dv}. Ставка возвращена.`); addActivity(`Blackjack: ничья, возврат ${format(amount)}`); recordRound('blackjack', 'draw') }
    else { setBlackMessage(`Дилер победил: ${dv} против ${p}. Попробуй ещё раз.`); addActivity(`Blackjack: проигрыш ${format(amount)}`); recordRound('blackjack', 'loss') }
  }
  const startBlackjack = () => {
    const amount = blackBet
    if (blackState === 'playing') return
    if (!validBet(amount)) { setBlackMessage('Введи целую ставку не меньше 10 RC'); return }
    if (amount > balance) { setBlackMessage('Недостаточно RC для ставки'); return }
    deckRef.current = createDeck(); setBalance(v => v - amount); addActivity(`Blackjack: ставка ${format(amount)}`)
    const player = [drawCard(), drawCard()], dealer = [drawCard(), drawCard()]
    setBlackCards(player); setDealerCards(dealer); setBlackState('playing')
    setBlackMessage(`Твоя сумма: ${handValue(player)}. У дилера открыта одна карта.`)
    if (handValue(player) === 21) finishBlackjack(player, dealer, amount)
  }
  const hit = () => {
    if (blackState !== 'playing') return
    const next = [...blackCards, drawCard()]
    setBlackCards(next)
    if (handValue(next) >= 21) finishBlackjack(next, dealerCards, blackBet)
    else setBlackMessage(`Твоя сумма: ${handValue(next)}. Берёшь ещё карту или остановишься?`)
  }
  const stand = () => { if (blackState === 'playing') finishBlackjack(blackCards, dealerCards, blackBet) }
  const rollDice = () => {
    const amount = diceBet
    if (!validBet(amount)) { setDiceMessage('Введи целую ставку не меньше 10 RC'); return }
    if (amount > balance) { setDiceMessage('Недостаточно RC для ставки'); return }
    setBalance(v => v - amount)
    const a = 1 + Math.floor(Math.random() * 6), b = 1 + Math.floor(Math.random() * 6), sum = a + b
    setDiceResult(sum)
    const win = diceGuess === 'high' ? sum > 7 : sum < 7
    if (win) { setBalance(v => v + amount * 2); setDiceMessage(`Выпало ${a} + ${b} = ${sum}. Победа! Выплата ${format(amount * 2)}.`); addActivity(`Кости: выигрыш ${format(amount * 2)}`); addXp(8); recordRound('dice', 'win') }
    else if (sum === 7) { setBalance(v => v + amount); setDiceMessage(`Выпало ${sum}. Ничья, ставка возвращена.`); addActivity(`Кости: ничья, возврат ${format(amount)}`); recordRound('dice', 'draw') }
    else { setDiceMessage(`Выпало ${a} + ${b} = ${sum}. Не угадал.`); addActivity(`Кости: проигрыш ${format(amount)}`); recordRound('dice', 'loss') }
  }

  const buyItem = (item: ShopItem) => {
    if (item.owned) return
    if (balance < item.price) { alert('Недостаточно Royal Coins'); return }
    setBalance(v => v - item.price)
    setShop(items => items.map(x => x.id === item.id ? { ...x, owned: true } : x))
    addActivity(`Магазин: куплено «${item.name}» за ${format(item.price)}`); addXp(5)
  }
  const toggleEquip = (item: ShopItem) => {
    if (!item.owned) return
    setEquipment(current => current[item.slot] === item.id ? { ...current, [item.slot]: undefined } : { ...current, [item.slot]: item.id })
    addActivity(equipment[item.slot] === item.id ? `Снят предмет «${item.name}»` : `Надет предмет «${item.name}»`)
  }
  const claimTask = (task: Task) => {
    if (task.claimed || task.progress < task.target) return
    setTasks(current => current.map(t => t.id === task.id ? { ...t, claimed: true } : t))
    setBalance(v => v + task.rc); addXp(task.xp); addActivity(`Задание «${task.title}»: получено ${format(task.rc)} и ${task.xp} XP`)
  }
  const cardsText = (cards: string[]) => cards.map((c, i) => <span className={`playing-card ${c.includes('♥') || c.includes('♦') ? 'red-card' : ''}`} key={i}>{c}</span>)

  const claimDailyBonus = () => {
    if (dailyBonusDate === today) return
    setBalance(v => v + 500); setDailyBonusDate(today)
    addActivity('Ежедневный бонус: +500 RC')
  }
  const spinFreeWheel = () => {
    if (wheelDate === today) return
    const prizes = [100, 250, 500, 1000]
    const prize = prizes[Math.floor(Math.random() * prizes.length)]
    setBalance(v => v + prize); setWheelDate(today)
    addActivity(`Колесо удачи: выиграно ${format(prize)}`)
    alert(`Колесо удачи принесло ${format(prize)}!`)
  }
  const collectCoins = () => {
    if (clicksToday >= 20) return
    const nextCount = clicksToday + 1
    setClickerDate(today); setClickerCount(nextCount); setBalance(v => v + 5)
    addActivity('Сбор монет: +5 RC')
  }
  const claimEmergency = () => {
    if (balance > 0 || emergencyDate === today) return
    setBalance(v => v + 300); setEmergencyDate(today)
    addActivity('Аварийная помощь: +300 RC')
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => go('home')}><span className="crown">♛</span><span>ROYAL <b>CASINO</b></span></button>
        <div className="cloud-status" aria-live="polite">☁ {cloudSyncStatus}</div>
        <div className="balance-pill">🪙 {format(balance)}</div>
      </header>
      <main className="main-content">
        {levelNotice && <div className="level-notice" role="status"><div className="notice-icon">{levelNotice.icon}</div><strong>Новое звание открыто!</strong><div>{levelNotice.title} · уровень {levelNotice.level}</div><button className="secondary" onClick={() => setLevelNotice(null)}>Понятно</button></div>}
        {page === 'home' && <section className="hero">
          <div className="eyebrow">WELCOME TO THE ROYAL CLUB</div><h1>ТВОЯ ИГРА.<span>ТВОИ ПРАВИЛА.</span></h1>
          <p>Добро пожаловать в ROYAL CASINO — клуб бесплатных виртуальных развлечений.</p>
          <div className="hero-actions"><button className="primary" onClick={() => go('games')}>Выбрать игру</button><button className="secondary" onClick={() => go('shop')}>Открыть магазин</button></div><button className="free-entry-button" onClick={() => go('free')}>🎁 Получить бесплатные RC</button>
          <div className="stat-grid"><div><strong>{format(balance)}</strong><small>ТВОЙ БАЛАНС</small></div><div><strong>{level}</strong><small>УРОВЕНЬ</small></div><div><strong>{currentVip.name.toUpperCase()}</strong><small>VIP-СТАТУС</small></div></div>
        </section>}
        {page === 'free' && <section className="free-panel">
          <button className="back" onClick={() => go('home')}>← На главную</button>
          <div className="eyebrow">ROYAL REWARDS</div><h2>Бесплатные RC</h2>
          <p className="muted">Пополняй игровой баланс бесплатно. Все награды — только виртуальные Royal Coins.</p>
          <article className="free-card"><div className="free-icon">🎁</div><div><h3>Ежедневный бонус</h3><p>Забирай 500 RC один раз в день.</p></div><button className={dailyBonusDate === today ? 'owned' : 'primary'} disabled={dailyBonusDate === today} onClick={claimDailyBonus}>{dailyBonusDate === today ? 'Уже получен' : 'Забрать +500 RC'}</button></article>
          <article className="free-card"><div className="free-icon">🎡</div><div><h3>Колесо удачи</h3><p>Одна бесплатная попытка в день. Приз: 100, 250, 500 или 1000 RC.</p></div><button className={wheelDate === today ? 'owned' : 'primary'} disabled={wheelDate === today} onClick={spinFreeWheel}>{wheelDate === today ? 'Попытка использована' : 'Крутить бесплатно'}</button></article>
          <article className="free-card"><div className="free-icon">🪙</div><div><h3>Сбор монет</h3><p>Нажимай и получай по 5 RC. Осталось на сегодня: {20 - clicksToday} из 20.</p></div><button className="primary" disabled={clicksToday >= 20} onClick={collectCoins}>{clicksToday >= 20 ? 'Лимит на сегодня' : 'Собрать +5 RC'}</button></article>
          <article className="free-card"><div className="free-icon">🛟</div><div><h3>Аварийная помощь</h3><p>Если баланс опустился до нуля, можно получить 300 RC один раз в день.</p></div><button className={balance > 0 || emergencyDate === today ? 'owned' : 'primary'} disabled={balance > 0 || emergencyDate === today} onClick={claimEmergency}>{balance > 0 ? 'Доступно при 0 RC' : emergencyDate === today ? 'Уже использовано' : 'Получить +300 RC'}</button></article>
          <div className="free-balance">Твой текущий баланс: <strong>{format(balance)}</strong></div>
        </section>}
        {page === 'leaderboard' && <section className="profile-panel leaderboard-panel">
          <button className="back" onClick={() => go('home')}>← На главную</button>
          <div className="eyebrow">ROYAL CLUB</div><h2>🏆 TOP игроков</h2>
          <p className="muted">Рейтинг по балансу виртуальных Royal Coins. Максимум 100 игроков.</p>
          {leaderboardLoading && <p className="muted">Загружаем рейтинг…</p>}
          {leaderboardError && <p className="result-text">{leaderboardError}</p>}
          {!leaderboardLoading && !leaderboardError && leaderboard.length === 0 && <p className="muted">Пока игроков нет в рейтинге.</p>}
          <div className="task-list">{leaderboard.map((player, index) => <article className="task-card leaderboard-row" key={player.user_id}>
            <div className="task-top"><div><h3>{index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`} {player.player_name || 'Королевский игрок'}</h3><p>{player.user_id === cloudUserId ? 'Это ваш профиль' : 'Игрок клуба'}</p></div><span className="task-reward">{Number(player.balance || 0).toLocaleString('ru-RU')} RC<br/>{player.avatar || '♛'}</span></div>
          </article>)}</div>
          <button className="secondary" onClick={() => setLeaderboardRefreshKey(v => v + 1)} disabled={leaderboardLoading}>Обновить рейтинг</button>
        </section>}
        {page === 'admin' && <section className="profile-panel leaderboard-panel">
          <button className="back" onClick={() => go('home')}>← На главную</button>
          <div className="eyebrow">ROYAL CONTROL</div><h2>🛡 Админ-панель</h2>
          {!adminCheckDone && <p className="muted">Проверяем права через сервер…</p>}
          {adminCheckDone && !adminAuthorized && <p className="result-text">Доступ запрещён или Edge Function royal-admin ещё не настроена. Клиент сам не выдаёт админские права.</p>}
          {adminAuthorized && <>
            <p className="muted">Управление балансами виртуальных RC. Сервер должен проверять и журналировать каждую операцию.</p>
            <label className="profile-label">Поиск по имени или user_id<input value={adminSearch} onChange={e => setAdminSearch(e.target.value)} placeholder="Имя или UUID"/></label>
            <button className="secondary" disabled={adminBusy} onClick={adminLoadPlayers}>{adminBusy ? 'Загрузка…' : 'Загрузить игроков'}</button>
            <div className="task-list">{adminPlayers.map(p => <article className="task-card" key={p.user_id}><div className="task-top"><div><h3>{p.avatar || '♛'} {p.player_name || 'Королевский игрок'}</h3><p>{p.user_id}</p></div><span className="task-reward">{Number(p.balance || 0).toLocaleString('ru-RU')} RC</span></div><button className="secondary" onClick={() => setAdminTargetUserId(p.user_id)}>Выбрать игрока</button></article>)}</div>
            <h3>Изменить виртуальный баланс</h3>
            <label className="profile-label">UUID игрока<input value={adminTargetUserId} onChange={e => setAdminTargetUserId(e.target.value)} placeholder="user_id из списка"/></label>
            <label className="profile-label">Изменение RC (+ начислить / − списать)<input type="number" step="1" min="-1000000" max="1000000" value={adminAmount} onChange={e => setAdminAmount(Number(e.target.value))}/></label>
            <label className="profile-label">Причина операции<input value={adminReason} maxLength={200} onChange={e => setAdminReason(e.target.value)}/></label>
            <button className="primary" disabled={adminBusy} onClick={adminAdjustBalance}>Применить изменение</button>
          </>}
          {adminMessage && <p className="result-text" role="status">{adminMessage}</p>}
          <small className="muted">Проверка роли, обновление баланса и журналирование выполняются на сервере Supabase, не в клиентском TSX.</small>
        </section>}
        {page === 'games' && <section><div className="section-head"><div><div className="eyebrow">GAME LOBBY</div><h2>Выбери игру</h2></div></div><div className="game-grid">
          <button className="game-card" onClick={() => go('roulette')}><div className="game-art">🎡</div><h3>Европейская рулетка</h3><p>Колесо, 37 чисел и ставки</p><span>ИГРАТЬ →</span></button>
          <button className="game-card" onClick={() => go('blackjack')}><div className="game-art">🂡</div><h3>Блэкджек</h3><p>Победи дилера, набрав 21</p><span>ИГРАТЬ →</span></button>
          <button className="game-card" onClick={() => go('dice')}><div className="game-art">🎲</div><h3>Кости</h3><p>Угадай сумму двух костей</p><span>ИГРАТЬ →</span></button>
        </div></section>}
        {page === 'roulette' && <section className="game-panel"><button className="back" onClick={() => go('games')}>← Все игры</button><div className="eyebrow">EUROPEAN ROULETTE</div><h2>Рулетка</h2><div className="roulette-wheel"><div className={`roulette-number ${rouletteColor}`}>{rouletteResult ?? '0'}</div></div><div className="result-text">{rouletteMessage}</div><div className="bet-controls"><label>Ставка RC<input type="number" min="10" value={rouletteBet.amount} onChange={e => setRouletteBet({ ...rouletteBet, amount: Number(e.target.value) })}/></label><label>Тип ставки<select value={rouletteBet.kind} onChange={e => setRouletteBet({ ...rouletteBet, kind: e.target.value as Bet['kind'] })}><option value="red">Красное ×2</option><option value="black">Чёрное ×2</option><option value="even">Чётное ×2</option><option value="odd">Нечётное ×2</option><option value="low">1–18 ×2</option><option value="high">19–36 ×2</option><option value="number">Точное число ×36</option></select></label>{rouletteBet.kind === 'number' && <label>Число<input type="number" min="0" max="36" value={rouletteBet.value ?? 7} onChange={e => setRouletteBet({ ...rouletteBet, value: Number(e.target.value) })}/></label>}<button className="primary" onClick={spinRoulette}>Крутить</button></div><div className="history"><b>Последние числа:</b><div className="history-balls">{history.length ? history.map((n, i) => <span key={`${n}-${i}`} className={n === 0 ? 'green' : RED.has(n) ? 'red' : 'black'}>{n}</span>) : 'Пока нет результатов'}</div></div></section>}
        {page === 'blackjack' && <section className="game-panel"><button className="back" onClick={() => go('games')}>← Все игры</button><div className="eyebrow">BLACKJACK • 21</div><h2>Блэкджек</h2><div className="blackjack-table"><div className="hand"><small>ДИЛЕР {blackState === 'done' ? `(${handValue(dealerCards)})` : ''}</small><div className="cards">{dealerCards.length ? cardsText(blackState === 'playing' ? [dealerCards[0], '??'] : dealerCards) : <span className="card-placeholder">Карты дилера</span>}</div></div><div className="table-divider">♠ • ♥ • ♦ • ♣</div><div className="hand"><small>ТЫ {blackCards.length ? `(${handValue(blackCards)})` : ''}</small><div className="cards">{blackCards.length ? cardsText(blackCards) : <span className="card-placeholder">Твои карты</span>}</div></div></div><div className="result-text">{blackMessage}</div><label className="single-input">Ставка RC<input type="number" min="10" value={blackBet} disabled={blackState === 'playing'} onChange={e => setBlackBet(Number(e.target.value))}/></label><div className="button-row">{blackState !== 'playing' ? <button className="primary" onClick={startBlackjack}>Начать раздачу</button> : <><button className="primary" onClick={hit}>Взять карту</button><button className="secondary" onClick={stand}>Хватит</button></>}</div></section>}
        {page === 'dice' && <section className="game-panel"><button className="back" onClick={() => go('games')}>← Все игры</button><div className="eyebrow">DICE TABLE</div><h2>Кости</h2><div className="dice-display"><span>🎲</span><strong>{diceResult ?? '—'}</strong><span>🎲</span></div><p className="muted">Угадай сумму двух костей: больше 7 или меньше 7. При 7 — возврат ставки.</p><div className="bet-controls"><label>Ставка RC<input type="number" min="10" value={diceBet} onChange={e => setDiceBet(Number(e.target.value))}/></label><label>Твой прогноз<select value={diceGuess} onChange={e => setDiceGuess(e.target.value as 'high' | 'low')}><option value="high">Больше 7</option><option value="low">Меньше 7</option></select></label><button className="primary" onClick={rollDice}>Бросить кости</button></div><div className="result-text">{diceMessage}</div></section>}
        {page === 'shop' && <section><div className="eyebrow">ROYAL STORE</div><h2>Магазин</h2><p className="muted">Покупай косметические предметы за виртуальные Royal Coins. Предметы не дают игрового преимущества.</p><div className="shop-grid">{shop.map(item => <article className="shop-card" key={item.id}><div className="shop-icon">{item.icon}</div><h3>{item.name}</h3><p>{item.description}</p><strong>{format(item.price)}</strong><button className={item.owned ? 'owned' : 'primary'} disabled={item.owned} onClick={() => buyItem(item)}>{item.owned ? 'Куплено' : 'Купить'}</button>{item.owned && <button className="secondary equip-button" onClick={() => toggleEquip(item)}>{equipment[item.slot] === item.id ? 'Снять' : `Надеть · ${item.slot === 'winEffect' ? 'эффект победы' : item.slot === 'frame' ? 'рамка' : item.slot === 'avatar' ? 'аватар' : 'стол'}`}</button>}</article>)}</div><div className="equipment-summary"><h3>Текущая экипировка</h3>{(['frame', 'avatar', 'winEffect', 'table'] as Slot[]).map(slot => <div key={slot}><span>{slot === 'frame' ? 'Рамка' : slot === 'avatar' ? 'Аватар' : slot === 'winEffect' ? 'Эффект победы' : 'Оформление стола'}</span><b>{equippedItem(slot)?.name || 'Не выбрано'}</b></div>)}</div></section>}
        {page === 'vip' && <section className="vip-panel"><div className="eyebrow">ROYAL PRIVILEGES</div><h2>VIP-клуб</h2><div className="vip-crown">{currentVip.icon}</div><h3>{currentVip.name} VIP</h3><p>Демонстрационная система статусов. VIP-уровень открывается игровым опытом и не требует платежей.</p><div className="vip-progress"><div className="progress-label"><span>Текущий статус</span><b>Уровень {currentVip.level}</b></div><div className="xp-track"><span style={{ width: `${nextVip ? Math.min(100, ((level - currentVip.level) / (nextVip.level - currentVip.level)) * 100) : 100}%` }}/></div><small>{nextVip ? `Следующий статус: ${nextVip.name} на ${nextVip.level} уровне` : 'Максимальный VIP-статус достигнут'}</small></div><div className="vip-tier-list">{vipTiers.map(t => <div key={t.name} className={level >= t.level ? 'tier unlocked' : 'tier'}><span>{t.icon} {t.name}</span><small>{level >= t.level ? 'Открыт' : `Уровень ${t.level}`}</small></div>)}</div>{legacyVip && <p className="muted">На старом сохранении была активирована демо-отметка VIP; она сохранена.</p>}</section>}
        {page === 'tasks' && <section><div className="eyebrow">DAILY CHALLENGES</div><h2>Ежедневные задания</h2><p className="muted">Задания обновляются каждый день. Награды начисляются только в виртуальных RC и XP.</p><div className="task-list">{tasks.map(task => <article className="task-card" key={task.id}><div className="task-top"><div><h3>{task.title}</h3><p>{task.description}</p></div><span className="task-reward">🪙 {task.rc} RC<br/>⭐ {task.xp} XP</span></div><div className="progress-label"><span>Прогресс</span><b>{task.progress}/{task.target}</b></div><div className="xp-track"><span style={{ width: `${Math.min(100, task.progress / task.target * 100)}%` }}/></div><button className={task.claimed ? 'owned' : 'primary'} disabled={task.claimed || task.progress < task.target} onClick={() => claimTask(task)}>{task.claimed ? 'Награда получена' : task.progress >= task.target ? 'Забрать награду' : 'Выполняется'}</button></article>)}</div><small className="muted">Получено наград сегодня: {totalTaskRewards}/{tasks.length}</small></section>}
        {page === 'profile' && <section className="profile-panel"><div className="eyebrow">PLAYER PROFILE</div><div className={`avatar ${profileFrame}`}><span>{equippedItem('avatar')?.icon || avatar}</span></div><label className="profile-label">Имя игрока<input value={playerName} maxLength={24} onChange={e => setPlayerName(e.target.value)}/></label><div className="avatar-picker"><span>Выбери аватар</span><div>{avatars.map(a => <button key={a} className={avatar === a ? 'selected' : ''} onClick={() => setAvatar(a)}>{a}</button>)}</div></div><h2>{playerName || 'Королевский игрок'}</h2><span className="status">{currentVip.icon} {currentVip.name.toUpperCase()} VIP</span><div className="profile-stats"><div><b>{format(balance)}</b><small>БАЛАНС</small></div><div><b>{level}/50</b><small>УРОВЕНЬ</small></div><div><b>{xp}/{level * 100}</b><small>ОПЫТ</small></div></div><div className="progress-label"><b>{level >= 50 ? 'Максимальный уровень' : `До уровня ${level + 1}`}</b><span>{Math.round(xpProgress)}%</span></div><div className="xp-track"><span style={{ width: `${xpProgress}%` }}/></div><div className="profile-stats extended"><div><b>{stats.rounds}</b><small>РАУНДОВ</small></div><div><b>{stats.wins}</b><small>ПОБЕД</small></div><div><b>{stats.losses}</b><small>ПОРАЖЕНИЙ</small></div><div><b>{stats.draws}</b><small>НИЧЬИХ</small></div></div><div className="achievement-panel"><h3>Звания и достижения</h3><p>{currentReward ? `${currentReward.icon} ${currentReward.title}` : '♟ Участник клуба'}</p>{levelRewards.map(r => <div className="activity-row" key={r.level}><span>{r.icon} {r.title}</span><small>{level >= r.level ? 'Открыто' : `Уровень ${r.level}`}</small></div>)}<div className="activity-row"><span>🎮 Первый игровой раунд</span><small>{stats.rounds > 0 ? 'Открыто' : 'Не открыто'}</small></div><div className="activity-row"><span>🏆 Первая победа</span><small>{stats.wins > 0 ? 'Открыто' : 'Не открыто'}</small></div></div><div className="equipment-summary"><h3>Экипировка</h3>{(['frame', 'avatar', 'winEffect', 'table'] as Slot[]).map(slot => <div key={slot}><span>{slot === 'frame' ? 'Рамка' : slot === 'avatar' ? 'Аватар' : slot === 'winEffect' ? 'Эффект победы' : 'Стол'}</span><b>{equippedItem(slot)?.name || 'Не выбрано'}</b></div>)}</div><div className="activity-log"><h3>Последние операции</h3>{activity.length ? activity.slice(0, 15).map(item => <div className="activity-row" key={item.id}><span>{item.text}</span><small>{item.date}</small></div>) : <p className="muted">Пока действий нет.</p>}</div></section>}
      </main>
      <nav className="bottom-nav">{adminAuthorized && nav('🛡 Админ', 'admin')}{nav('⌂ Главная', 'home')}{nav('♠ Игры', 'games')}{nav('🏆 TOP', 'leaderboard')}{nav('🛍 Магазин', 'shop')}{nav('☀ Задания', 'tasks')}{nav('🎁 RC', 'free')}{nav('👑 VIP', 'vip')}{nav('☺ Профиль', 'profile')}</nav>
      <footer>ROYAL CASINO <span>•</span> DEMO VERSION • ТОЛЬКО ВИРТУАЛЬНЫЕ RC</footer>
    </div>
  )
}
