import { useEffect, useRef, useState } from 'react'
import { Api, InMemoryAuthProvider, InMemoryKVS, Socket } from '@concrnt/client'
import { MdMenu, MdPushPin } from 'react-icons/md'
import { Card, type Post } from './Card'

interface Group {
    id: string
    posts: Post[]
    expires: number
}

interface Body {
    x: number
    y: number
    dx: number
    dy: number
}

const SCHEMA = 'https://schema.concrnt.world/m/'

const defaults = {
    timeline: '',
    host: '',
    ttl: '60',
    initial: '8',
    speed: '5',
    scale: '1',
    bg: '#0b0d12',
    pattern: 'none'
}

function App() {
    const [config, setConfig] = useState(() => ({
        ...defaults,
        ...Object.fromEntries(new URLSearchParams(location.search))
    }))
    const configRef = useRef(config)
    const timeline = config.timeline
    const host = config.host || (timeline.split('/')[2] ?? '')
    const configured = timeline !== '' && host.includes('.')
    const [menuOpen, setMenuOpen] = useState(!configured)

    const set = (key: keyof typeof defaults, value: string) => setConfig((c) => ({ ...c, [key]: value }))

    useEffect(() => {
        configRef.current = config
        document.documentElement.style.setProperty('--scale', config.scale)
        const params = new URLSearchParams()
        for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
            if (config[key] !== defaults[key]) params.set(key, config[key])
        }
        history.replaceState(null, '', `?${params}`)
    }, [config])

    const [groups, setGroups] = useState<Group[]>([])
    const groupsRef = useRef<Group[]>([])
    const boardRef = useRef<HTMLDivElement>(null)
    const [logos, setLogos] = useState<number[]>([])

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'd' && !(e.target instanceof HTMLInputElement)) setLogos((l) => [...l, Math.random()])
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [])

    useEffect(() => {
        if (!configured) return

        let disposed = false
        const commit = (next: Group[]) => {
            if (disposed) return
            groupsRef.current = next
            setGroups(next)
        }

        const api = new Api(host, new InMemoryAuthProvider(), new InMemoryKVS())
        const socket = new Socket(api)

        const resolveMedia = (url?: string) =>
            url?.startsWith('ccfs://') ? `https://${host}/api/v2/resolve?uri=${encodeURIComponent(url)}` : url

        const loadPost = async (uri: string): Promise<Post> => {
            const doc = await api.getDocument<any>(uri)
            const entity = await api.getEntity(doc.author)
            const segments = uri.split('/')
            const profile = await api
                .getDocument<any>(
                    `cckv://${doc.author}/concrnt.world/profiles/${segments[4] === 'profiles' ? segments[5] : 'main'}`,
                    entity.value.domain
                )
                .then((d) => d.value)
                .catch(() => undefined)
            const media = doc.value.medias?.[0]
            return {
                uri,
                schema: doc.schema,
                body: doc.value.body ?? '',
                emojis: doc.value.emojis ?? {},
                image: media?.mediaType.startsWith('image/') && !media.flag ? resolveMedia(media.mediaURL) : undefined,
                username: doc.value.profileOverride?.username ?? profile?.username ?? 'anonymous',
                avatar: resolveMedia(doc.value.profileOverride?.avatar ?? profile?.avatar)
            }
        }

        const ingest = async (href: string) => {
            let uri = href
            let doc = await api.getDocument<any>(uri)
            if (doc.schema === SCHEMA + 'reroute.json') {
                uri = doc.value.targetURI
                doc = await api.getDocument<any>(uri)
            }
            if (!['plaintext', 'markdown', 'mfm', 'media', 'reply'].some((s) => doc.schema === `${SCHEMA}${s}.json`)) {
                return
            }

            const expires = Date.now() + Number(configRef.current.ttl) * 1000
            const shown = groupsRef.current.find((g) => g.posts.some((p) => p.uri === uri))
            if (shown) {
                commit(groupsRef.current.map((g) => (g === shown ? { ...g, expires: Math.max(g.expires, expires) } : g)))
                return
            }

            const post = await loadPost(uri)
            if (doc.schema !== SCHEMA + 'reply.json') {
                commit([...groupsRef.current, { id: uri, posts: [post], expires }])
                return
            }

            const target: string = doc.value.targetURI
            const parent = groupsRef.current.find((g) => g.posts.some((p) => p.uri === target)) ?? {
                id: target,
                posts: [await loadPost(target)],
                expires
            }
            commit([
                ...groupsRef.current.filter((g) => g !== parent),
                { ...parent, posts: [...parent.posts, post], expires: Math.max(parent.expires, expires) }
            ])
        }

        const seen = new Set<string>()
        let queue = Promise.resolve()
        const enqueue = (href: string) => {
            seen.add(href)
            queue = queue
                .then(() => ingest(href))
                .catch((e) => console.error(e))
                .then(() => new Promise((resolve) => setTimeout(resolve, 300)))
        }

        let opened = false
        socket.addOpenListener(async () => {
            const limit = opened ? Infinity : Number(configRef.current.initial)
            opened = true
            const items = (await api.getTimelineRecent([timeline])).filter((item) => item.href && !seen.has(item.href))
            for (const item of items) seen.add(item.href!)
            for (const item of items.slice(0, limit).reverse()) enqueue(item.href!)
        })

        socket.listen([timeline], (event) => {
            if (event.type === 'created') {
                let href = event.uri
                for (;;) {
                    const sd = event.documents?.[href]
                    if (!sd) break
                    const document = JSON.parse(sd.document)
                    if (document.schema !== 'https://schema.concrnt.net/reference.json') break
                    href = document.value.href
                }
                if (!seen.has(href)) enqueue(href)
            }
            if (event.type === 'deleted') {
                commit(
                    groupsRef.current
                        .map((g) => ({ ...g, posts: g.posts.filter((p) => p.uri !== event.uri) }))
                        .filter((g) => g.posts.length > 0)
                )
            }
        })

        const bodies = new WeakMap<Element, Body>()
        let last = performance.now()
        let raf = requestAnimationFrame(function frame(now) {
            const dt = Math.min(now - last, 100) / 1000
            last = now
            const W = window.innerWidth
            const H = window.innerHeight
            const t = Date.now()
            const speed = (W * Number(configRef.current.speed)) / 100

            for (const el of boardRef.current!.children as HTMLCollectionOf<HTMLElement>) {
                const w = el.offsetWidth
                const h = el.offsetHeight
                let bounced = !bodies.has(el)
                let body = bodies.get(el)
                if (!body) {
                    const angle = (Math.floor(Math.random() * 4) + 0.25 + Math.random() * 0.5) * (Math.PI / 2)
                    body = {
                        x: Math.random() * (W - w),
                        y: Math.random() * (H - h),
                        dx: Math.cos(angle),
                        dy: Math.sin(angle)
                    }
                    bodies.set(el, body)
                }

                body.x += body.dx * speed * dt
                body.y += body.dy * speed * dt
                if (body.x < 0 || body.x + w > W) {
                    body.x = Math.max(0, Math.min(body.x, W - w))
                    body.dx = body.x === 0 ? Math.abs(body.dx) : -Math.abs(body.dx)
                    bounced = true
                }
                if (body.y < 0 || body.y + h > H) {
                    body.y = Math.max(0, Math.min(body.y, H - h))
                    body.dy = body.y === 0 ? Math.abs(body.dy) : -Math.abs(body.dy)
                    bounced = true
                }
                if (bounced && el.dataset.logo) el.style.color = `hsl(${Math.random() * 360} 90% 60%)`
                el.style.transform = `translate(${body.x}px, ${body.y}px)`
                el.style.opacity = String(Math.min(1, (Number(el.dataset.expires) - t) / 1000))
            }

            if (groupsRef.current.some((g) => g.expires < t)) {
                commit(groupsRef.current.filter((g) => g.expires >= t))
            }
            raf = requestAnimationFrame(frame)
        })

        return () => {
            commit([])
            disposed = true
            cancelAnimationFrame(raf)
            socket.dispose()
        }
    }, [configured, timeline, host])

    return (
        <>
            <div
                className="board"
                ref={boardRef}
                data-pattern={config.pattern}
                style={{ backgroundColor: config.bg }}
            >
                {groups.map((group) => (
                    <div
                        className="group"
                        key={group.id}
                        data-expires={group.expires}
                        onClick={() => {
                            const expires =
                                group.expires === Infinity ? Date.now() + Number(config.ttl) * 1000 : Infinity
                            groupsRef.current = groupsRef.current.map((g) =>
                                g.id === group.id ? { ...g, expires } : g
                            )
                            setGroups(groupsRef.current)
                        }}
                    >
                        {group.posts.map((post) => (
                            <Card key={post.uri} post={post} />
                        ))}
                        {group.expires === Infinity && <MdPushPin className="pin" />}
                    </div>
                ))}
                {logos.map((id) => (
                    <div
                        className="group"
                        key={id}
                        data-logo
                        data-expires={Infinity}
                        onClick={() => setLogos(logos.filter((l) => l !== id))}
                    >
                        <svg viewBox="0 0 200 100" fill="currentColor">
                            <text
                                x="100"
                                y="56"
                                textAnchor="middle"
                                fontSize="64"
                                fontWeight="900"
                                fontStyle="italic"
                                fontFamily="'Arial Black', sans-serif"
                            >
                                DVD
                            </text>
                            <path
                                fillRule="evenodd"
                                d="M10,80a90,14 0 1,0 180,0a90,14 0 1,0 -180,0ZM78,80a22,4 0 1,0 44,0a22,4 0 1,0 -44,0Z"
                            />
                        </svg>
                    </div>
                ))}
            </div>
            <div
                className="menu"
                data-open={menuOpen}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLElement).blur()
                }}
            >
                <label>
                    タイムライン
                    <input
                        type="text"
                        placeholder="cckv://example.com/concrnt.world/communities/xxxx"
                        defaultValue={config.timeline}
                        onBlur={(e) => set('timeline', e.target.value.trim())}
                    />
                </label>
                <label>
                    接続先サーバー
                    <input
                        type="text"
                        placeholder={timeline.split('/')[2] ?? ''}
                        defaultValue={config.host}
                        onBlur={(e) => set('host', e.target.value.trim())}
                    />
                </label>
                <label>
                    滞留時間(秒)
                    <input type="number" min="1" value={config.ttl} onChange={(e) => set('ttl', e.target.value)} />
                </label>
                <label>
                    起動時に出す件数(最大 16)
                    <input
                        type="number"
                        min="0"
                        max="16"
                        value={config.initial}
                        onChange={(e) => set('initial', e.target.value)}
                    />
                </label>
                <label>
                    移動速度 {config.speed}
                    <input
                        type="range"
                        min="0"
                        max="20"
                        step="0.5"
                        value={config.speed}
                        onChange={(e) => set('speed', e.target.value)}
                    />
                </label>
                <label>
                    スケール {config.scale}
                    <input
                        type="range"
                        min="0.5"
                        max="3"
                        step="0.1"
                        value={config.scale}
                        onChange={(e) => set('scale', e.target.value)}
                    />
                </label>
                <label>
                    背景色
                    <input type="color" value={config.bg} onChange={(e) => set('bg', e.target.value)} />
                </label>
                <label>
                    背景パターン
                    <select value={config.pattern} onChange={(e) => set('pattern', e.target.value)}>
                        <option value="none">なし</option>
                        <option value="grid">方眼紙</option>
                        <option value="dots">ドット方眼</option>
                        <option value="stripes">斜線</option>
                    </select>
                </label>
            </div>
            <button className="menu-button" onClick={() => setMenuOpen(!menuOpen)}>
                <MdMenu size={24} />
            </button>
        </>
    )
}

export default App
