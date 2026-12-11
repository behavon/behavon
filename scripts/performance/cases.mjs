import assert from "node:assert/strict";

const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const command = (B, run) => {
  const port = B.createPort({ send: B.SignalType() });
  return () => {
    B.useSignal(port, "send", B.useCallback(run, []));
    B.useExport(port, "send");
  };
};

function committed(B, model) {
  let result;
  const reader = B.createModel(() => { [result] = B.useModel(model); });
  reader.dispose();
  return result;
}

export function cases(add) {
  for (const same of [false, true]) {
    add("D1", same ? "calculate-hit" : "calculate-miss", () => {
      let sum = 0;
      return {
        step(i) { sum += (same ? 0 : i) * 3 + 1; },
        verify(n) {
          assert.equal(sum, same ? n : n + 3*n*(n+1)/2);
          return { sum };
        },
      };
    });
  }
  add("D1", "loop", () => ({ step() {}, verify() {} }));
  for (const id of ["D1","D2"]) {
    add(id, "sync-vary", B => scalar(B, id, false), 16384);
  }
  add("D1", "sync-calculate", () => {
    let sum = 0;
    return {
      step(i) { sum += 3*i + 1; },
      verify(n) { assert.equal(sum, 3*n*(n+1)/2+n); return { sum }; },
    };
  }, 16384);
  for (const same of [false, true]) {
    for (const id of ["D1", "D2", "D3", "D4"]) {
      add(id, same ? "repeat" : "vary", B => scalar(B, id, same));
    }
  }
  add("D2", "read", B => scalar(B, "read", true));
  add("D3", "caller-guard", B => scalar(B, "D3", true, { guard: true }));
  for (const change of [false, true]) for (const used of [false, true]) {
    add("D5", (change ? "miss" : "hit") + (used ? "-used" : "-unused"),
      B => scalar(B, "D5", false, { change, used }));
  }
  add("D5", "revisit", B => scalar(B, "D5", false, { change: true, used: true, revisit: true }));
  for (const total of [8, 128]) for (const changed of [0, 1, total]) {
    for (const cleanup of [false, true]) {
      add("D6", total + "-" + changed + (cleanup ? "-cleanup" : "-bare"),
        B => scalar(B, "D6", false, { total, changed, cleanup }), 64);
    }
  }
  for (const listeners of [0, 1, 16]) {
    for (const same of [false, true]) add("D7", listeners + (same ? "-repeat" : "-vary"),
      B => snapshot(B, listeners, same));
  }
  for (const [total, targets, rows] of [[0,0,0],[1,1,0],[1,1,2000],[32,1,0],[32,32,0],
    [1024,1,0],[1024,1024,0]]) {
    const label = total + "-" + targets + "-rows" + rows;
    add("D8", label, B => connections(B, total, targets, rows, false), total > 100 ? 8 : 64);
    if (total) add("D9", label, B => connections(B, total, targets, rows, true), 1);
  }
  for (const [total, active] of [[2,2],[32,2],[32,32]]) {
    for (const mode of ["ordinary", "commit", "rollback"]) {
      add("D10", mode + "-" + total + "-" + active, B => transfer(B, total, active, mode), 32);
    }
  }
  for (const lazy of [false, true]) add("D11", lazy ? "deferred" : "eager", B => lifecycle(B, lazy), 1);
  for (const build of ["prod", "dev"]) for (const mode of ["off", "count", "observe"]) {
    add("D12", build + "-" + mode, (B, I) => inspector(B, I, build, mode), 128, build);
  }
}

function scalar(B, id, same, options = {}) {
  let value = 0, evaluations = 0, commands = 0, computed = 0, used = 0;
  let effects = 0, cleanups = 0, update, cell, read = 0;
  const { total, changed, cleanup, change } = options;
  const reduce = (_, x) => { commands++; return x; };
  const model = id === "D1" ? null : B.createModel(() => {
    evaluations++;
    if (id === "D2" || id === "read") {
      cell = B.useMutable(id === "read" ? 1 : 0);
      return;
    }
    [value, update] = id === "D4" ? B.useReducer(reduce, 0) : B.useState(0);
    if (id === "D5") {
      const key = options.revisit ? value % 2 : change ? value : 0;
      const result = B.useMemo(() => { computed++; return key * 3 + 1; }, [key]);
      if (options.used) used += result;
    }
    for (let j = 0; j < total; j++) {
      B.useEffect(() => {
        effects++;
        if (cleanup) return () => { cleanups++; };
      }, [j < changed ? value : 0]);
    }
    return value;
  });
  if (id === "D1") update = x => { value = x; };
  if (id === "D2") update = x => cell.set(x);
  if (id === "read") update = () => { read += cell.get(); };
  return {
    step(i) { if (!options.guard || value !== 1) update(same ? 1 : i); },
    verify(n) {
      const count = same ? 1 : n;
      if (cell) {
        assert.equal(cell.get(), count);
        assert.equal(read, id === "read" ? n : 0);
      } else {
        assert.equal(value, count);
        if (model) assert.equal(committed(B, model), count);
      }
      if (same && model && !cell && !options.guard) assert.ok(evaluations >= 2 && evaluations <= n+1);
      else assert.equal(evaluations, !model ? 0 : cell ? 1 : options.guard ? 2 : n + 1);
      if (id === "D4") assert.equal(commands, n);
      if (id === "D5") {
        if (!change) assert.ok(computed <= 1);
        else if (options.used && !options.revisit) assert.equal(computed, n + 1);
        else assert.ok(computed <= n + 1);
        const sum = options.revisit ? Math.ceil(n/2) : change ? n*(n+1)/2 : 0;
        assert.equal(used, options.used ? n + 1 + 3*sum : 0);
      }
      if (total) {
        assert.equal(effects, total + changed*n);
        assert.equal(cleanups, cleanup ? changed*n : 0);
      }
      return { value: cell ? cell.get() : value, evaluations, commands, computed, used, effects, cleanups, read };
    },
    close() {
      model?.dispose();
      if (cleanup) assert.equal(cleanups, effects);
    },
  };
}

function snapshot(B, listeners, same) {
  const port = B.createPort({ data: B.SnapshotType() });
  let publish, calls = 0, errors = 0, expected;
  const model = B.createModel(() => {
    const id = B.useExport(port, "data");
    [, publish] = B.useSnapshot(id);
  });
  const get = B.getSnapshot(model.data);
  const stops = series(listeners, j => B.subscribe(model.data)(() => {
    if (calls++ % listeners !== j || get() !== expected) errors++;
  }));
  return {
    step(i) { expected = same ? 1 : i; publish(expected); },
    verify(n) {
      assert.equal(get(), same ? 1 : n);
      assert.equal(errors, 0);
      assert.equal(calls, (same ? 1 : n) * listeners);
      return { value: get(), calls };
    },
    close() { for (const stop of stops) stop(); model.dispose(); },
  };
}

function connections(B, total, targets, rows, wiring) {
  let calls = 0, errors = 0, expected, owner, sends = 0;
  const fire = command(B, () => { sends++; });
  const source = B.createModel(fire), other = B.createModel(fire);
  const port = B.createPort({ receive: B.SlotType() });
  const destinations = series(total, j => B.createModel(() => {
    const data = rows ? B.useArrayState(() => Array(rows).fill(1))[0] : null;
    B.useSlot(port, "receive", B.useCallback(x => {
      if (calls++ % targets !== j || x !== expected || (data && data[x % rows] !== 1)) errors++;
    }, [data]));
  }));
  let disconnect, beforeDisconnect;
  function wire() {
    owner = B.createModel(() => {
      const a = B.usePort(source), b = B.usePort(other);
      disconnect = series(total, j => B.useConnect((j < targets ? a : b).send,
        B.usePort(destinations[j]).receive));
    });
  }
  if (!wiring) wire();
  const send = i => { expected = i; source.send(i); };
  return {
    step: wiring ? wire : send,
    phases: wiring ? {
      lookup() { send(1); beforeDisconnect = calls; },
      disconnect() { for (const stop of disconnect) stop(); },
    } : {},
    verify(n) {
      if (wiring) { assert.equal(beforeDisconnect, targets); send(2); }
      assert.equal(sends, wiring ? 2 : n);
      assert.equal(errors, 0);
      assert.equal(calls, n * targets);
      return { calls, sends };
    },
    close() { owner.dispose(); for (const d of destinations) d.dispose(); source.dispose(); other.dispose(); },
  };
}

function transfer(B, total, active, mode) {
  const labels = series(total, () => B.createId({ balance: B.StateType() }).balance);
  let evaluations = 0, runs = 0;
  const accounts = series(total, j => {
    let value, set;
    const register = command(B, x => {
      if (mode === "ordinary") return set(x);
      const child = B.createId();
      B.transaction.start(child, [labels[j]]);
      B.transaction.run(child, access => access.set(labels[j], x));
      B.transaction.commit(child);
    });
    const model = B.createModel(() => {
      evaluations++;
      [value, set] = B.useLabelState(labels[j], 1000);
      register();
      return value;
    });
    return { model, read: () => value, write: x => model.send(x) };
  });

  const balance = (j, i) => 1000 + (j % 2 ? i : -i);
  const root = B.createModel(command(B, i => {
    runs++;
    if (mode === "ordinary") {
      for (let j = 0; j < active; j++) accounts[j].write(balance(j, i));
      return;
    }
    const id = B.createId();
    B.transaction.start(id, []);
    B.transaction.run(id, () => {
      for (let j = 0; j < active; j++) accounts[j].write(balance(j, i));
    });
    B.transaction[mode](id);
  }));
  return {
    step: i => root.send(i),
    verify(n) {
      assert.equal(runs, n);
      assert.equal(evaluations, total + (mode === "rollback" ? 0 : n*active));
      accounts.forEach((a, j) => {
        const expected = j >= active || mode === "rollback" ? 1000 : j % 2 ? 1000+n : 1000-n;
        assert.equal(a.read(), expected);
        assert.equal(committed(B, a.model), expected);
      });
      return { evaluations, runs, first: accounts[0].read(), second: accounts[1].read() };
    },
    close() { root.dispose(); for (const a of accounts) a.model.dispose(); },
  };
}

function lifecycle(B, lazy) {
  let model, result, seed, prepared = 0, calls = 0, disposed = 0;
  function prepare() {
    prepared++;
    let x = 0;
    for (let j = 1; j <= 256; j++) x += j;
    return x;
  }
  const register = command(B, i => { calls++; result = (seed ??= prepare()) + i; });
  return {
    step() {
      model = B.createModel(() => {
        if (!lazy) seed = prepare();
        B.useEffect(() => () => { disposed++; }, []);
        register();
      });
    },
    phases: {
      first() { model.send(1); },
      repeat() { for (let i = 2; i <= 65; i++) model.send(i); },
      dispose() { model.dispose(); },
    },
    verify() {
      assert.deepEqual([result, prepared, calls, disposed], [32961, 1, 65, 1]);
      return { result, prepared, calls, disposed };
    },
  };
}

function inspector(B, I, build, mode) {
  let events = 0, observed = 0;
  const off = mode === "off" ? null : I.runtimeInspector.subscribe(event => {
    events++;
    if (mode === "observe") observed += JSON.stringify(event).length;
  });
  const work = scalar(B, "D3", false);
  const initial = events;
  return {
    step: work.step,
    verify(n) {
      const delivered = events - initial;
      const result = work.verify(n);
      const active = build === "dev" && mode !== "off";
      assert.equal(delivered > 0, active);
      assert.equal(observed > 0, active && mode === "observe");
      return { ...result, events: delivered };
    },
    close() { work.close(); off?.(); },
  };
}
