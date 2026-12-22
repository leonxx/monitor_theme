import type { CSSProperties } from "react"
import { ArrowDown, ArrowUp } from "lucide-react"
import {
  siAlmalinux, siAlpinelinux, siArchlinux, siCentos, siDebian, siFedora, siLinux, siOpensuse, siRedhat,
  siRockylinux, siUbuntu, type SimpleIcon,
} from "simple-icons"

import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { formatPct, Meter } from "@/components/Meter"
import { LatencyValue, LossValue, PingPanel, useCardPing, type PingOptions } from "@/components/PingPanel"
import type { Node } from "@/lib/api"
import { bytes, daysUntil, FOREVER, osName, pair, percent, rate, sinceSeen, uptime, uptimeShort } from "@/lib/format"
import { cn } from "@/lib/utils"

// Emitted as files and fetched on first use, so a page carries only the flags its
// nodes are in rather than all 265. vite.config.ts keeps them from being inlined
// into the bundle as data URLs. The simplified set, because this theme is
// embedded in the hub binary: flag-icons' detailed emblems total 1.95 MiB against
// 174 KiB here, a difference invisible at 18 by 12 pixels.
const FLAGS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("/node_modules/country-flag-icons/3x2/*.svg", {
      query: "?url",
      import: "default",
      eager: true,
    }),
  ).map(([path, url]) => [path.match(/([\w-]+)\.svg$/)![1], url]),
)

// Matched against the whole release name, since "Red Hat Enterprise Linux" and
// "Raspbian GNU/Linux" do not lead with one word to key on. The distributions a
// VPS ships with; the rest take the penguin. Each logo costs 1-6 KB of entry
// bundle, so the list stays at what hosts offer.
const DISTROS: [string, SimpleIcon][] = [
  ["debian", siDebian], ["raspbian", siDebian], ["ubuntu", siUbuntu], ["alpine", siAlpinelinux],
  ["centos", siCentos], ["rocky", siRockylinux], ["almalinux", siAlmalinux], ["red hat", siRedhat],
  ["fedora", siFedora], ["arch", siArchlinux], ["opensuse", siOpensuse],
]

/**
 * This period's usage as the plan meters it. The hub computes it; the switch
 * below serves only a hub from before `month_used`.
 */
function monthUsage(node: Node): number {
  if (typeof node.month_used === "number") return node.month_used
  const { month_rx: rx, month_tx: tx } = node
  switch (node.traffic_mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    default:
      return rx + tx
  }
}

// A node that has reported once has told the hub its shape -- cores, memory,
// disk -- and the hub retains its traffic totals whether connected or not. A node
// that never connected is the only case with nothing to show.
function deployed(node: Node) {
  return node.cpu_cores > 0 || node.mem_total > 0
}

/**
 * The dot plus how long the machine has been up, or once it is gone, how long it
 * has been absent -- the first question asked of an offline node. Both are
 * durations, so the badge keeps its shape either way.
 */
export function Status({ node, short = false, className }: { node: Node; short?: boolean; className?: string }) {
  const down = sinceSeen(node)
  const span = short ? uptimeShort : uptime
  const label = node.online
    ? `在线 ${node.metrics ? span(node.metrics.uptime) : ""}`
    : deployed(node)
      ? `离线 ${down >= 60 ? span(down) : ""}`
      : "未接入"
  return (
    // Muted once it stops reporting: the figures on the page are genuine, merely
    // no longer current.
    <Badge
      className={cn("tnum shrink-0 gap-1.5 font-normal", !node.online && "text-muted-foreground", className)}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          node.online ? "bg-online" : deployed(node) ? "bg-offline" : "bg-muted-foreground/40",
        )}
      />
      {label.trim()}
    </Badge>
  )
}

/** Where the machine is: its flag, or the bare code for one the set lacks. */
export function Country({ node }: { node: Node }) {
  if (!node.country) return null
  const src = FLAGS[node.country]
  if (!src) {
    return (
      <Badge className="shrink-0 font-normal text-muted-foreground">
        {node.country}
      </Badge>
    )
  }
  return (
    <img
      src={src}
      alt={node.country}
      title={node.country}
      className="h-3 w-4.5 shrink-0 rounded-[2px] ring-1 ring-foreground/10"
    />
  )
}

/**
 * The distribution's logo in its brand colour, standing in for the name, which
 * shows on hover. Mixed toward white on the dark theme, where AlmaLinux's black
 * and CentOS's navy would otherwise vanish.
 */
function OsIcon({ os }: { os: string }) {
  const name = os.toLowerCase()
  const icon = DISTROS.find(([key]) => name.includes(key))?.[1] ?? siLinux
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      style={{ "--brand": `#${icon.hex}` } as CSSProperties}
      className="size-3 shrink-0 fill-(--brand) dark:fill-[color-mix(in_oklab,var(--brand)_60%,white)]"
    >
      <title>{osName(os)}</title>
      <path d={icon.path} />
    </svg>
  )
}

// Traffic uses the plan's own counting rule, so the bar matches the quota the
// node is billed against.
function trafficFoot(node: Node) {
  return node.traffic_limit > 0
    ? pair(monthUsage(node), node.traffic_limit)
    : `${bytes(monthUsage(node))} / ${FOREVER}`
}

// No date means nothing expires: a permanent host, or one with no renewal set. A
// blank corner asserts neither. The days are the hub's count: it renews an online
// node by its own calendar, and counting on the visitor's would show the node
// expired for hours before that. Only a hub from before `expires_in` leaves the
// count to the browser.
function Expiry({ node }: { node: Node }) {
  const days = node.expires_in !== undefined ? node.expires_in : daysUntil(node.expires_at)
  if (days === null) return <span className="whitespace-nowrap text-xs text-muted-foreground" title="永不到期">{FOREVER}</span>
  const tone = days < 0 ? "text-destructive" : days <= 7 ? "text-warn" : "text-muted-foreground"
  return (
    <span className={cn("tnum whitespace-nowrap text-xs", tone)}>
      {days < 0 ? `已过期 ${-days} 天` : `${days} 天后到期`}
    </span>
  )
}

export type CardMode = "auto" | "compact" | "full"

export function NodeCard({ node, onOpen, ping, mode = "auto" }: {
  node: Node
  onOpen: () => void
  ping?: PingOptions | null
  mode?: CardMode
}) {
  const m = node.metrics
  const isDeployed = deployed(node)
  // A machine that has reported and stopped gets a red border, so an outage shows
  // from across the page. One that never connected is not an outage.
  const down = !node.online && isDeployed
  const pingState = useCardPing(node.id, ping, isDeployed)
  const compactProbes = pingState.probes.slice(0, 3)
  const cpuPct = m ? m.cpu : null
  const memPct = m ? percent(m.mem_used, m.mem_total) : null
  const diskPct = m ? percent(m.disk_used, m.disk_total) : null
  const trafficPct = node.traffic_limit > 0 ? percent(monthUsage(node), node.traffic_limit) : null

  const showCompact = mode !== "full"
  const showFull = mode !== "compact"
  const cardPadding = mode === "compact" ? "px-3 py-2.5" : mode === "full" ? "p-4" : "px-3 py-2.5 min-[601px]:p-4"

  return (
    <Card
      onClick={onOpen}
      // min-w-0: a grid item sizes to its content unless told otherwise, and the
      // OS line below does not wrap, so on a phone the card would grow past its
      // column and scroll the page sideways. The truncate inside only takes effect
      // once the card is allowed to be narrower.
      className={cn(
        "min-w-0 cursor-pointer gap-0 transition-colors hover:border-ring",
        cardPadding,
        down && "border-[color-mix(in_oklab,var(--signal-5)_60%,transparent)]",
      )}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen())}
    >
      {showCompact && (
        <div className={mode === "auto" ? "min-w-0 min-[601px]:hidden" : "min-w-0"}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Country node={node} />
              <h3 className="truncate text-sm font-medium" title={node.name}>{node.name}</h3>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Status node={node} short className="px-1.5 py-0.5 text-[11px]" />
              {isDeployed && (
                <span className="tnum inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px]" title="此刻的网速">
                  <span className="inline-flex items-center gap-0.5">
                    <ArrowDown className="size-2.5 shrink-0 text-muted-foreground" />
                    {m ? rate(m.net_rx) : "—"}
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <ArrowUp className="size-2.5 shrink-0 text-muted-foreground" />
                    {m ? rate(m.net_tx) : "—"}
                  </span>
                </span>
              )}
            </div>
          </div>

          {isDeployed ? (
            <>
              <div className="tnum mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-tight">
                <span className="whitespace-nowrap">
                  <span className="text-muted-foreground">CPU</span>{" "}
                  <span className="font-medium">{formatPct(cpuPct)}</span>
                </span>
                <span className="whitespace-nowrap">
                  <span className="text-muted-foreground">内存</span>{" "}
                  <span className="font-medium">{formatPct(memPct)}</span>
                </span>
                <span className="whitespace-nowrap">
                  <span className="text-muted-foreground">硬盘</span>{" "}
                  <span className="font-medium">{formatPct(diskPct)}</span>
                </span>
                <span className="whitespace-nowrap" title={trafficFoot(node)}>
                  <span className="text-muted-foreground">流量</span>{" "}
                  <span className="font-medium">{bytes(monthUsage(node))}</span>
                </span>
                <span className="whitespace-nowrap" title="TCP / UDP 连接数">
                  <span className="text-muted-foreground">连接</span>{" "}
                  <span className="font-medium">{m ? `${m.tcp}/${m.udp}` : "—"}</span>
                </span>
              </div>

              {ping && (compactProbes.length > 0 ? (
                <div className="tnum mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] leading-tight">
                  {compactProbes.map((probe) => (
                    <span
                      key={probe.id}
                      className="inline-flex min-w-0 items-baseline gap-1 whitespace-nowrap"
                      title={`${probe.name} · 近 ${ping.hours} 小时丢包率`}
                    >
                      <span className="truncate text-muted-foreground">{probe.name}</span>
                      <LatencyValue probe={probe} className="shrink-0 text-[11px]" />
                      <LossValue probe={probe} className="shrink-0 text-[11px]" />
                    </span>
                  ))}
                </div>
              ) : !pingState.data ? (
                <div
                  className="mt-1.5 text-[11px] leading-tight text-muted-foreground"
                  title={pingState.error ? `延迟读取失败：${pingState.error}` : "正在读取延迟…"}
                >
                  {pingState.error ? `延迟读取失败：${pingState.error}` : "正在读取延迟…"}
                </div>
              ) : null)}
            </>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              还没有接入。在后台生成安装命令并执行一次。
            </p>
          )}
        </div>
      )}

      {showFull && (
        <div className={mode === "auto" ? "hidden min-w-0 min-[601px]:block" : "min-w-0"}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <Country node={node} />
                <h3 className="truncate font-medium" title={node.name}>{node.name}</h3>
              </div>
              <p className="mt-1 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                {node.os && <OsIcon os={node.os} />}
                <span className="truncate">
                  {node.os
                    ? [node.virt !== "none" && node.virt, node.arch].filter(Boolean).join(" · ")
                    : "等待首次上报"}
                </span>
              </p>
            </div>
            {/* State right, identity left, one line each. */}
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Status node={node} short />
              <Expiry node={node} />
            </div>
          </div>

          {/* One layout for both states: a disconnected node still knows its
              cores, memory, disk size and traffic totals, and showing those with
              the live figures blank beats a stretched card with one line in it. */}
          {isDeployed ? (
            <>
              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4">
                {/* The core count sits under the bar like the other meters' raw
                    numbers. No load averages: in a container they are the host
                    machine's, not its own. */}
                <Meter
                  label="CPU"
                  pct={cpuPct}
                  foot={`${node.cpu_cores} 核`}
                />
                <Meter
                  label="内存"
                  pct={memPct}
                  foot={m ? pair(m.mem_used, m.mem_total) : bytes(node.mem_total)}
                />
                <Meter
                  label="硬盘"
                  pct={diskPct}
                  foot={m ? pair(m.disk_used, m.disk_total) : bytes(node.disk_total)}
                />
                <Meter
                  label="流量"
                  pct={trafficPct}
                  empty={FOREVER}
                  foot={trafficFoot(node)}
                />
              </div>

              {/* Live throughput, one quiet line aligned under the meters' two
                  columns. The month's usage is on the 流量 bar above. */}
              <div className="tnum mt-3 grid grid-cols-2 gap-x-4 text-xs" title="此刻的网速">
                <span className="inline-flex items-center gap-2 truncate">
                  <span className="inline-flex items-center gap-1">
                    <ArrowDown className="size-3 text-muted-foreground" />
                    {m ? rate(m.net_rx) : "—"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <ArrowUp className="size-3 text-muted-foreground" />
                    {m ? rate(m.net_tx) : "—"}
                  </span>
                </span>
                <span className="inline-flex items-center justify-end gap-2 truncate">
                  <span className="inline-flex items-center gap-1" title="TCP 连接数">
                    <span className="text-muted-foreground">TCP</span>
                    {m?.tcp ?? "—"}
                  </span>
                  <span className="inline-flex items-center gap-1" title="UDP 连接数">
                    <span className="text-muted-foreground">UDP</span>
                    {m?.udp ?? "—"}
                  </span>
                </span>
              </div>

              {ping && <PingPanel hours={ping.hours} state={pingState} />}
            </>
          ) : (
            /* Never connected: nothing to plot, so the card stays short rather than
               padding out to match its neighbours. */
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              还没有接入。在后台生成安装命令并执行一次。
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
