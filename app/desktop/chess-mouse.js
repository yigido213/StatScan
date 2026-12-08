'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
public static class ChessMouse {
    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X; public int Y; }
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
    private static IntPtr target;
    private static IntPtr RootAt(int x, int y) {
        return GetAncestor(WindowFromPoint(new Point{X=x, Y=y}), 2);
    }
    private static bool OnBoard(int x, int y) {
        return target != IntPtr.Zero && GetForegroundWindow() == target && RootAt(x,y) == target;
    }
    public static bool Bind(int x, int y) {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        target = RootAt(x,y);
        return OnBoard(x,y);
    }
    private static bool CursorUnchanged(Point expected) {
        Point actual;
        return GetForegroundWindow() == target && GetAsyncKeyState(1) >= 0 &&
            GetCursorPos(out actual) && actual.X == expected.X && actual.Y == expected.Y;
    }
    private static bool Glide(Point from, Point to) {
        double dx = (double)to.X - from.X, dy = (double)to.Y - from.Y;
        double distance = Math.Sqrt(dx*dx + dy*dy);
        if (distance == 0) return CursorUnchanged(from);
        double bend = Math.Min(70, distance*.17);
        double cx = from.X + dx*.52 - dy/distance*bend;
        double cy = from.Y + dy*.52 + dx/distance*bend;
        int steps = (int)Math.Min(38, Math.Max(9, 9 + Math.Sqrt(distance)));
        Point expected = from;
        for (int i = 1; i <= steps; i++) {
            if (!CursorUnchanged(expected)) return false;
            double t = (double)i/steps;
            t = t*t*(3 - 2*t);
            double u = 1-t;
            Point next = new Point {
                X = (int)Math.Round(u*u*from.X + 2*u*t*cx + t*t*to.X),
                Y = (int)Math.Round(u*u*from.Y + 2*u*t*cy + t*t*to.Y)
            };
            if (!SetCursorPos(next.X,next.Y)) return false;
            expected = next;
            if (i < steps) Thread.Sleep(10);
        }
        return CursorUnchanged(to);
    }
    public static bool Play(int ax, int ay, int bx, int by) {
        Point cursor;
        if (!OnBoard(ax,ay) || !OnBoard(bx,by) || GetAsyncKeyState(1) < 0 || !GetCursorPos(out cursor)) return false;
        Point from = new Point { X = ax, Y = ay };
        Point to = new Point { X = bx, Y = by };
        if (!Glide(cursor,from) || !OnBoard(ax,ay)) return false;
        mouse_event(2,0,0,0,UIntPtr.Zero);
        mouse_event(4,0,0,0,UIntPtr.Zero);
        Thread.Sleep(100);
        if (!OnBoard(bx,by) || !Glide(from,to) || !OnBoard(bx,by)) return false;
        mouse_event(2,0,0,0,UIntPtr.Zero);
        mouse_event(4,0,0,0,UIntPtr.Zero);
        Glide(to,cursor);
        return true;
    }
}
'@
while ($line = [Console]::ReadLine()) {
  $a = $line.Split(' ')
  if ($a[0] -eq 'bind') { $ok = [ChessMouse]::Bind([int]$a[1], [int]$a[2]) }
  else { $ok = [ChessMouse]::Play([int]$a[1], [int]$a[2], [int]$a[3], [int]$a[4]) }
  [Console]::WriteLine($(if ($ok) { 'OK' } else { 'NO' }))
}
`;

function createChessMouse(center) {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout });
  let pending;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    pending?.(false);
    lines.close();
    child.kill();
  }
  function send(command) {
    if (closed || pending) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(close, 3500);
      pending = (result) => {
        clearTimeout(timer);
        pending = null;
        resolve(result);
      };
      child.stdin.write(command + '\n');
    });
  }
  child.on('error', close);
  child.on('exit', close);
  child.stdin.on('error', close);
  lines.on('line', (line) => pending?.(line === 'OK'));
  const ready = send(`bind ${center.x} ${center.y}`);
  return { close, ready, play: async (from, to) => await ready && send(`play ${from.x} ${from.y} ${to.x} ${to.y}`) };
}

module.exports = { createChessMouse };
