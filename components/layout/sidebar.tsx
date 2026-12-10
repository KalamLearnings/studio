"use client";

import * as React from "react";
import Link from "next/link";
import NextImage from "next/image";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Image,
  Volume2,
  Type,
  BookMarked,
  Gamepad2,
  Joystick,
  Ticket,
  ShoppingBag,
  Users,
  Settings,
  LogOut,
  ClipboardCheck,
  Clapperboard,
  Languages,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useReviewCountStore } from "@/lib/stores/reviewCountStore";

interface NavItem {
  title: string;
  href: string;
  icon: React.ElementType;
}

/** The item whose href is the longest prefix of the path is the active one (`/review/audio` is Films, not Review). */
function activeHref(pathname: string, items: readonly NavItem[]): string | null {
  const hits = items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  return hits.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

const navItems: NavItem[] = [
  { title: "Curricula", href: "/curricula", icon: BookOpen },
  { title: "Assets", href: "/assets", icon: Image },
  { title: "Audio", href: "/audio", icon: Volume2 },
  // Words: the connections map (CG-1). Families and Concepts redirect there.
  { title: "Words", href: "/words", icon: Type },
  // The four review pages live inside Review now. Their old routes keep
  // working until CW-12 removes them.
  { title: "Review", href: "/review", icon: ClipboardCheck },
  // Film lines: the voices of the app's films (GM-730), the first owner of /review/audio.
  { title: "Films", href: "/review/audio", icon: Clapperboard },
  // The owner's translation review (I18N R-10).
  { title: "Translations", href: "/review/translations", icon: Languages },
  { title: "Books", href: "/books", icon: BookMarked },
  { title: "Games", href: "/games", icon: Gamepad2 },
  // Prices, unlocks and star thresholds of the arcade games (GM-548).
  { title: "Arcade", href: "/arcade", icon: Joystick },
  { title: "Promos", href: "/promo-codes", icon: Ticket },
  { title: "Shop", href: "/shop-items", icon: ShoppingBag },
  { title: "Team", href: "/team", icon: Users },
];

const bottomNavItems: NavItem[] = [
  { title: "Settings", href: "/settings", icon: Settings },
];

interface SidebarProps {
  onSignOut?: () => void;
}

export function Sidebar({ onSignOut }: SidebarProps) {
  const pathname = usePathname();
  const reviewCount = useReviewCountStore((s) => s.count);

  return (
    <aside className="flex h-full w-20 flex-col border-r bg-sidebar text-sidebar-foreground">
      {/* Logo / Brand */}
      <div className="flex h-16 items-center justify-center border-b">
        <NextImage
          src="/logo.png"
          alt="Studio"
          width={40}
          height={40}
          className="rounded-lg"
          priority
        />
      </div>

      {/* Navigation */}
      <div className="min-h-0 flex-1 py-3">
        <nav className="flex flex-col items-center gap-0.5 px-2">
          {navItems.map((item) => {
            const isActive = item.href === activeHref(pathname, navItems);
            const Icon = item.icon;
            const count = item.href === "/review" && reviewCount ? reviewCount : null;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                aria-label={count ? `${item.title}, ${count} waiting` : undefined}
                className={cn(
                  "relative flex flex-col items-center gap-1 rounded-lg px-2 py-2 text-center transition-colors w-full",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="h-6 w-6 shrink-0" />
                <span className="text-[10px] font-medium leading-tight">
                  {item.title}
                </span>
                {count !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground"
                  >
                    {count > 999 ? "999+" : count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom Nav */}
      <div className="border-t px-2 py-3">
        <nav className="flex flex-col items-center gap-0.5">
          {bottomNavItems.map((item) => {
            const isActive = pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg px-2 py-2 text-center transition-colors w-full",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="h-6 w-6 shrink-0" />
                <span className="text-[10px] font-medium leading-tight">
                  {item.title}
                </span>
              </Link>
            );
          })}

          {/* Sign Out */}
          <Button
            variant="ghost"
            onClick={onSignOut}
            className="flex flex-col items-center gap-1 h-auto px-2 py-2 w-full text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <LogOut className="h-6 w-6 shrink-0" />
            <span className="text-[10px] font-medium leading-tight">
              Sign Out
            </span>
          </Button>
        </nav>
      </div>
    </aside>
  );
}
