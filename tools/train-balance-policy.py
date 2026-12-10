#!/usr/bin/env python3
"""Design and train the balancing policy used by scripts/run-balance.sh.

Needs numpy and onnx. Writes balance-policy.onnx (copy it to assets/).
The plant model here matches bench/src/bin/balance.rs.
"""
import numpy as np, sys
g=9.81; Mc=0.5; mp=0.05
def deriv(s,u,l):
    x,xd,th,thd=s; st,ct=np.sin(th),np.cos(th)
    tmp=(u+mp*l*thd*thd*st)/(Mc+mp)
    thdd=(g*st-ct*tmp)/(l*(4/3-mp*ct*ct/(Mc+mp)))
    xdd=tmp-mp*l*thdd*ct/(Mc+mp)
    return np.array([xd,xdd,thd,thdd])
def lin(l,dt):
    e=1e-6; A=np.zeros((4,4)); B=np.zeros((4,1)); z=np.zeros(4)
    for i in range(4):
        d=np.zeros(4); d[i]=e; A[:,i]=(deriv(d,0,l)-deriv(-d,0,l))/(2*e)
    B[:,0]=(deriv(z,e,l)-deriv(z,-e,l))/(2*e)
    return np.eye(4)+A*dt, B*dt
def lqr(l,dt,Q,R):
    A,B=lin(l,dt); P=Q.copy()
    for _ in range(20000):
        K=np.linalg.solve(R+B.T@P@B,B.T@P@A); P=Q+A.T@P@(A-B@K)
    return K
def run(l,K,delay,period,T=10.0,umax=10.0,seed=1,policy=None):
    # plant at 1 kHz (4 substeps); controller samples every `period`, action lands `delay` later
    rng=np.random.default_rng(seed); s=np.array([0,0,0.02,0]); u=0.0; t=0.0; h=0.00025
    next_sample=0.0; pending=[]; maxth=0
    while t<T:
        if t>=next_sample:
            a=float(policy(s)) if policy else float(np.clip(-(K@s)[0],-umax,umax))
            pending.append((t+delay,a)); next_sample=t+period
        while pending and pending[0][0]<=t: u=pending.pop(0)[1]
        kick=0.0
        if int(t/h)%4000==2000: kick=0.6*(1 if int(t/1.0)%2 else -1)   # 1 ms shove on the cart every second
        s=s+h*deriv(s,u+kick+rng.normal(0,0.05),l); t+=h
        maxth=max(maxth,abs(s[2]))
        if abs(s[2])>0.8 or abs(s[0])>1.0: return t,maxth
    return None,maxth
# Train a small policy network (4 -> 32 -> 32 -> 1, tanh, no biases) to imitate
# an LQR controller for a cart with a short pole, and export it as ONNX.
import onnx
from onnx import helper, TensorProto, numpy_helper
L=0.015; UMAX=10.0
Q=np.diag([20,1,100,1.0]); R=np.array([[0.05]])
K=lqr(L,0.001,Q,R)
teacher=lambda S: UMAX*np.tanh(-(S@K.T)/UMAX)
rng=np.random.default_rng(0)
scale=np.array([0.5,1.5,0.4,4.0],dtype=np.float32)       # typical size of each input
def sample(n):
    k=rng.choice([1.0,0.3,0.05],size=(n,1))               # many samples near upright, where precision matters
    return (rng.normal(size=(n,4))*scale*k).astype(np.float32)
H=32
W=[rng.normal(size=(4,H))*0.5, rng.normal(size=(H,H))/np.sqrt(H), rng.normal(size=(H,1))/np.sqrt(H)]
m=[np.zeros_like(w) for w in W]; v=[np.zeros_like(w) for w in W]
def fwd(X):
    a0=X/scale; h1=np.tanh(a0@W[0]); h2=np.tanh(h1@W[1]); return a0,h1,h2,h2@W[2]
for step in range(1,30001):
    X=sample(512); Y=teacher(X)/UMAX
    a0,h1,h2,out=fwd(X); err=(out-Y)
    w=1.0/(0.02+np.abs(Y))                                 # relative error, so small commands are learned as well
    gout=2*err*w/len(X)
    g2=h2.T@gout; d2=(gout@W[2].T)*(1-h2**2); g1=h1.T@d2; d1=(d2@W[1].T)*(1-h1**2); g0=a0.T@d1
    lr=3e-3*(0.1**(step/15000))
    for i,gr in enumerate([g0,g1,g2]):
        m[i]=0.9*m[i]+0.1*gr; v[i]=0.999*v[i]+0.001*gr*gr
        W[i]-=lr*(m[i]/(1-0.9**step))/(np.sqrt(v[i]/(1-0.999**step))+1e-8)
    if step%5000==0: print(step, float(np.mean(np.abs(err))), flush=True)
W0=(W[0]/scale[:,None]).astype(np.float32); W1=W[1].astype(np.float32); W2=(W[2]*UMAX).astype(np.float32)
policy=lambda s: (np.tanh(np.tanh(s.astype(np.float32)@W0)@W1)@W2)[0]
X=sample(20000)*0.2; print("mean |net-teacher| near upright (N):", float(np.mean(np.abs(np.array([policy(x) for x in X[:2000]])-teacher(X[:2000])[:,0]))))
for d,p in [(0.0001,0.001),(0.003,0.003),(0.005,0.005),(0.013,0.013),(0.02,0.02)]:
    f,mx=run(L,K,d,p,T=20,policy=policy); print("net  delay %.1f ms:"%(d*1e3), "ok, max tilt %.3f rad"%mx if f is None else "FALLS at %.2f s"%f)
nodes=[helper.make_node("MatMul",["state","w0"],["a"]),helper.make_node("Tanh",["a"],["b"]),
       helper.make_node("MatMul",["b","w1"],["c"]),helper.make_node("Tanh",["c"],["d"]),
       helper.make_node("MatMul",["d","w2"],["force"])]
graph=helper.make_graph(nodes,"balance-policy",[helper.make_tensor_value_info("state",TensorProto.FLOAT,[1,4])],
    [helper.make_tensor_value_info("force",TensorProto.FLOAT,[1,1])],
    [numpy_helper.from_array(W0,"w0"),numpy_helper.from_array(W1,"w1"),numpy_helper.from_array(W2,"w2")])
model=helper.make_model(graph,opset_imports=[helper.make_opsetid("",13)]); model.ir_version=8
onnx.checker.check_model(model); onnx.save(model,"balance-policy.onnx")
import os; print("saved", os.path.getsize("balance-policy.onnx"), "bytes; K =", np.round(K,2))
