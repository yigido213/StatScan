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
    public static IntPtr ForegroundTarget() {
        return target != IntPtr.Zero && GetForegroundWindow() == target ? target : IntPtr.Zero;
    }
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
function Test-BotUrl([string]$value) {
  $value = $value.Trim()
  if ($value -notmatch '^[a-z]+://') { $value = 'https://' + $value }
  $url = $null
  return ([Uri]::TryCreate($value, [UriKind]::Absolute, [ref]$url) -and $url.Scheme -eq 'https' -and
    $url.IsDefaultPort -and !$url.UserInfo -and $url.Host -in @('chess.com','www.chess.com') -and
    $url.AbsolutePath -match '^/([a-z]{2}(-[a-z]{2})?/)?play/computer(/login)?/?$')
}

# Restrict rematches to the browser's real address bar and the bot game document.
function Test-BotAddress($root) {
  $edits = $root.FindAll([Windows.Automation.TreeScope]::Descendants,
    [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Edit))
  foreach ($edit in $edits) {
    if ($edit.Current.IsOffscreen -or $edit.Current.Name -notin @('Address and search bar', 'Adres ve arama çubuğu', 'Search or enter address', 'Adresi gir veya ara', 'Search with Google or enter address')) { continue }
    $ancestor = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($edit)
    $inPage = $false
    while ($null -ne $ancestor) {
      if ($ancestor.Current.ControlType -eq [Windows.Automation.ControlType]::Document) { $inPage = $true; break }
      $ancestor = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($ancestor)
    }
    if ($inPage) { continue }
    $address = $null
    if (!$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$address)) { continue }
    if (Test-BotUrl $address.Current.Value) { return $true }
  }
  return $false
}

function Invoke-BotRematch {
  $target = [ChessMouse]::ForegroundTarget()
  if ($target -eq [IntPtr]::Zero) { return $false }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $root = [Windows.Automation.AutomationElement]::FromHandle($target)
  if (!(Test-BotAddress $root)) { return $false }
  $scope = [Windows.Automation.TreeScope]::Descendants
  $property = [Windows.Automation.AutomationElement]::ControlTypeProperty
  $documents = @($root.FindAll($scope, [Windows.Automation.PropertyCondition]::new($property, [Windows.Automation.ControlType]::Document)) |
    Where-Object { !$_.Current.IsOffscreen })
  $next = @(foreach ($document in $documents) {
    $buttons = @($document.FindAll($scope, [Windows.Automation.PropertyCondition]::new($property, [Windows.Automation.ControlType]::Button)) |
      Where-Object { !$_.Current.IsOffscreen -and $_.Current.IsEnabled })
    $resultButtons = @($buttons | Where-Object { $_.Current.Name.Trim() -in @('New Bot','Yeni Bot','Game Review','Oyun İncelemesi') })
    if ($resultButtons.Count -gt 0) {
      $buttons | Where-Object { $_.Current.Name.Trim() -in @('Rematch','Rövanş','New 10 min','New 10 min game','Yeni 10 dk') }
    }
  })
  $tenMinute = @($next | Where-Object { $_.Current.Name.Trim() -in @('New 10 min','New 10 min game','Yeni 10 dk') })
  if ($tenMinute.Count -gt 0) { $next = $tenMinute }
  if ($next.Count -ne 1 -or [ChessMouse]::ForegroundTarget() -ne $target -or !(Test-BotAddress $root)) { return $false }
  $invoke = $null
  if (!$next[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$invoke)) { return $false }
  $invoke.Invoke()
  return $true
}

while ($line = [Console]::ReadLine()) {
  $a = $line.Split(' ')
  if ($a[0] -eq 'bind') { $ok = [ChessMouse]::Bind([int]$a[1], [int]$a[2]) }
  elseif ($a[0] -eq 'rematch') {
    try { $ok = Invoke-BotRematch } catch { $ok = $false }
  }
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
  return { close, ready, rematch: async () => await ready && send('rematch'),
    play: async (from, to) => await ready && send(`play ${from.x} ${from.y} ${to.x} ${to.y}`) };
}

module.exports = { createChessMouse };
