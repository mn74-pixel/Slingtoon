import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveContact} from '../src/physics.js';
const floor = {nx:0, ny:-1, depth:1};
function bounce(x,y,e,sx=0) {
  const v={x,y}, body={avatarRadius:35};
  resolveContact({x:0,y:0},v,floor,e,body,{x:sx,y:0});
  return {...v,spin:body.spin};
}
test('quiet support preserves slide while spring returns energy',()=>{
  assert.equal(bounce(20,6,.4).y,0);
  assert.equal(bounce(20,6,.4).x,20);
  assert.ok(bounce(20,6,1.05).y < -6);
});
test('spin follows slip against the platform',()=>{
  assert.equal(bounce(120,200,.4,120).spin,0);
  assert.ok(bounce(120,200,.4,240).spin<0);
  assert.ok(bounce(120,200,.4,0).spin>0);
});
