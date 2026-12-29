'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MachineService } = require('../service');
const { installMethods } = require('../lib/service/install');
const { SpoolMethods } = require('../lib/service/spool');
const { makeTempSync } = require('../../test-support/run-dir');

test('real methods keep class descriptors and support instance stubs and prototype-only instances', () => {
  const descriptor = Object.getOwnPropertyDescriptor(MachineService.prototype, 'emitEvent');
  assert.deepEqual([descriptor.enumerable, descriptor.writable, descriptor.configurable], [false, true, true]);
  const bare = Object.create(MachineService.prototype);
  assert.equal(bare.emitEvent, descriptor.value);
  const instance = new MachineService({ stateDir: makeTempSync('service-methods-') });
  assert.equal(instance.emitEvent, descriptor.value);
  const stub = () => 'stub';
  instance.emitEvent = stub;
  assert.equal(instance.emitEvent(), 'stub');
  assert.equal(MachineService.prototype.emitEvent, descriptor.value);
});

test('existing prototype names are refused with class and method in the message', () => {
  class Target { duplicate() {} }
  class FileMethods { duplicate() {} }
  assert.throws(() => installMethods(Target, [FileMethods]), /Duplicate method duplicate on FileMethods/);
});
test('two files cannot install the same method', () => {
  class Target {}
  class FirstMethods { duplicate() {} }
  class SecondMethods { duplicate() {} }
  assert.throws(() => installMethods(Target, [FirstMethods, SecondMethods]), /Duplicate method duplicate on SecondMethods/);
});
test('getters and setters are refused', () => {
  class GetterMethods { get value() { return 1; } }
  class SetterMethods { set value(v) {} }
  for (const source of [GetterMethods, SetterMethods]) {
    class Target {}
    assert.throws(() => installMethods(Target, [source]), /Non-method value/);
  }
});
test('non-function prototype values are refused', () => {
  class Target {}
  class FileMethods {}
  FileMethods.prototype.value = 1;
  assert.throws(() => installMethods(Target, [FileMethods]), /Non-method value on FileMethods/);
});
test('static methods are refused', () => {
  class Target {}
  class FileMethods { static value() {} }
  assert.throws(() => installMethods(Target, [FileMethods]), /Static member value on FileMethods/);
});
test('static fields are refused', () => {
  class Target {}
  class FileMethods { static value = 1; }
  assert.throws(() => installMethods(Target, [FileMethods]), /Static member value on FileMethods/);
});
test('static methods named name or length are refused', () => {
  class NameMethods { static name() {} }
  class LengthMethods { static length() {} }
  for (const source of [NameMethods, LengthMethods]) {
    class Target {}
    assert.throws(() => installMethods(Target, [source]), /Static member (name|length)/);
  }
});
test('static fields named name or length are refused', () => {
  class NameMethods { static name = 1; }
  class LengthMethods { static length = 1; }
  for (const source of [NameMethods, LengthMethods]) {
    class Target {}
    assert.throws(() => installMethods(Target, [source]), /Static member (name|length)/);
  }
});
test('default emitEvent has spool identity and an instance stub differs', () => {
  const original = SpoolMethods.prototype.emitEvent;
  assert.equal(MachineService.prototype.emitEvent, original);
  const instance = Object.create(MachineService.prototype);
  instance.emitEvent = () => {};
  assert.notEqual(instance.emitEvent, original);
});
