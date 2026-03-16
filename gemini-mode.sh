#!/bin/bash
# Toggle Gemini forced mode on/off.
# When ON: bot skips Claude and goes straight to Gemini.
# When OFF: bot uses Claude normally (with Gemini as automatic fallback).

FLAG="/home/ubuntu/gobot/.force_gemini"

if [ -f "$FLAG" ]; then
  rm "$FLAG"
  echo "✅ Gemini mode OFF — bot will use Claude normally"
else
  touch "$FLAG"
  echo "⚡ Gemini mode ON — bot will skip Claude and use Gemini directly"
fi
