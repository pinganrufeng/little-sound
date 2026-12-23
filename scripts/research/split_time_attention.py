import onnx,sys,numpy as np
from onnx import helper as H, TensorProto as TP, numpy_helper as NH
kind=sys.argv[1]; m=onnx.load('sw6.onnx'); g=m.graph
P={o:i for i,n in enumerate(g.node) for o in n.output}; init={i.name:i for i in g.initializer}
use={}
for i,n in enumerate(g.node):
    for x in n.input: use.setdefault(x,[]).append(i)
val={v.name:[d.dim_value for d in v.type.tensor_type.shape.dim] for v in onnx.shape_inference.infer_shapes(onnx.load('sw6.onnx',load_external_data=False),data_prop=True).graph.value_info}
drop=set(); add={}; cnt=[0,0]
if kind in('scan','flash'):
    for i,n in enumerate(g.node):
        if n.op_type!='Softmax': continue
        a=g.node[P[n.input[0]]]; b=g.node[use[n.output[0]][0]]; assert a.op_type==b.op_type=='MatMul' and len(use[n.output[0]])==1
        q,kt=a.input; v=b.input[1]; out=b.output[0]; B,h,S,_=val[n.output[0]]; time=S>1000; cnt[time]+=1; N=n.output[0]
        if kind=='scan':
            if not time: continue
            sb=lambda s:(H.make_tensor_value_info(s,TP.FLOAT,None))
            body=H.make_graph([H.make_node('MatMul',['q','k'],['w']),H.make_node('Softmax',['w'],['p'],axis=-1),H.make_node('MatMul',['p','v'],['o'])],'b'+N,[H.make_tensor_value_info('q',TP.FLOAT,[h,S,64]),H.make_tensor_value_info('k',TP.FLOAT,[h,64,S]),H.make_tensor_value_info('v',TP.FLOAT,[h,S,64])],[H.make_tensor_value_info('o',TP.FLOAT,[h,S,64])])
            new=[H.make_node('Scan',[q,kt,v],[out],body=body,num_scan_inputs=3)]
        else:
            t=g.node[P[kt]]; assert t.op_type=='Transpose' and list(t.attribute[0].ints)==[0,1,3,2],(t.op_type,t.attribute); k=t.input[0]; sh=N+'_s3'; s4=N+'_s4'
            g.initializer.extend([NH.from_array(np.array([B,S,h*64],np.int64),sh),NH.from_array(np.array([B,S,h,64],np.int64),s4)]); new=[]; fl=[]
            for nm,x in(('q',q),('k',k),('v',v)):
                new+=[H.make_node('Transpose',[x],[N+nm+'t'],perm=[0,2,1,3]),H.make_node('Reshape',[N+nm+'t',sh],[N+nm+'r'])]; fl.append(N+nm+'r')
            new+=[H.make_node('MultiHeadAttention',fl,[N+'_m'],domain='com.microsoft',num_heads=h,scale=1.0),H.make_node('Reshape',[N+'_m',s4],[N+'_m4']),H.make_node('Transpose',[N+'_m4'],[out],perm=[0,2,1,3])]
        drop|={P[n.input[0]],i,use[n.output[0]][0]}; add[use[n.output[0]][0]]=new
nodes=[]
for i,n in enumerate(g.node):
    if i in add: nodes+=add[i]
    elif i not in drop: nodes.append(n)
del g.node[:]; g.node.extend(nodes)
if kind=='flash': m.opset_import.append(H.make_opsetid('com.microsoft',1))
onnx.save(m,f'sw6_{kind}.onnx'); print(kind,'freq/time blocks',cnt,'nodes',len(nodes))
