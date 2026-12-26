#!/usr/bin/env python3
"""Remap unchanged guide paragraphs' Source lines from a git base to the working tree.

Changed paragraphs retain their hand-checked references. Deleted source lines are
reported and left in place for a person to review. Run again after other merges.
"""
import difflib
import re
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

if len(sys.argv) not in (2, 4) or (len(sys.argv) == 4 and sys.argv[2] != '--hand-base'):
    sys.exit('usage: remap-sources.py BASE_COMMIT [--hand-base COMMIT]')
base = sys.argv[1]
hand_base = sys.argv[3] if len(sys.argv) == 4 else None
ref = re.compile(r'`([^`\s:]+):(\d+)(?:-(\d+))?`')


def git_text(path, revision=base):
    result = subprocess.run(['git', 'show', f'{revision}:{path}'], capture_output=True, text=True)
    return result.stdout if result.returncode == 0 else None


def paragraphs(text):
    return re.split(r'(\n\s*\n)', text)


@lru_cache(None)
def line_map(path, revision):
    old = git_text(path, revision)
    file = Path(path)
    if old is None or not file.is_file():
        return {}
    a, b = old.splitlines(), file.read_text().splitlines()
    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    return {i + 1: j + 1 for tag, lo, hi, target, _ in matcher.get_opcodes()
            if tag == 'equal' for i, j in zip(range(lo, hi), range(target, target + hi - lo))}


changed = 0
for file in sorted(Path('docs/guide').glob('*.md')):
    original = git_text(file.as_posix())
    if original is None:
        continue
    old, new = paragraphs(original), paragraphs(file.read_text())
    # A source paragraph belongs to the prose immediately before it. Only a
    # unique exact prose match authorizes replacing its references from the base.
    matches = {}
    for i, part in enumerate(old):
        if part.startswith('Source: ') and i >= 2:
            matches.setdefault(old[i - 2], []).append(part)
    heading = ''
    hand = {
        'threads.md': {'What does Send now do?', 'How can I see what the thread’s helpers are doing?', 'What does the queue delivery status mean?', 'What if a quiet agent does not get my queued messages?', 'What happens to messages when a helper stops?', 'What if an agent may have missed a message?', 'What if the lead stops or I am finished with a thread?', 'What if the lead ends a turn before finishing my request?', 'What if the new lead cannot finish starting?'},
        'agents-and-models.md': {'What happens when an account reaches its usage limit?', 'Where can I see agents and their terminals?'},
        'assistant-and-project-lead.md': {'What automatic notices does the assistant show?', 'Where do I see a failed start, and how do I restart?'},
        'cards.md': {'What does Needs you mean?'},
    }
    hand_matches = {}
    hand_original = git_text(file.as_posix(), hand_base) if hand_base else None
    if hand_original is not None:
        hand_parts = paragraphs(hand_original)
        for j, source in enumerate(hand_parts):
            if source.startswith('Source: ') and j >= 2:
                hand_matches.setdefault(hand_parts[j - 2], []).append(source)
    for i, part in enumerate(new):
        if part.startswith('### '):
            heading = part.splitlines()[0][4:]
        if not part.startswith('Source: ') or i < 2:
            continue
        is_hand = heading in hand.get(file.name, set())
        if is_hand and not hand_base:
            continue
        revision = hand_base if is_hand else base
        choices = (hand_matches if is_hand else matches).get(new[i - 2], [])
        if len(choices) != 1 or new.count(new[i - 2]) != 1:
            continue
        origin = choices[0]
        def convert(match):
            path, first, last = match.groups()
            nums = [int(first)] + ([int(last)] if last else [])
            mapping = line_map(path, revision)
            cited = range(nums[0], nums[-1] + 1) if last else nums
            missing = [n for n in cited if n not in mapping]
            if missing:
                print(f'{file}: deleted or missing {path}:{",".join(map(str, missing))}')
            if any(n not in mapping for n in nums):
                return match.group(0)
            return f'`{path}:{mapping[nums[0]]}' + (f'-{mapping[nums[1]]}' if last else '') + '`'
        mapped = ref.sub(convert, origin)
        if mapped != part:
            new[i] = mapped
            changed += 1
    text = ''.join(new)
    if text != file.read_text():
        file.write_text(text)
print(f'Remapped {changed} Source paragraphs')
