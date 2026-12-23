// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Build-time CSP patch for `occt-import-js` (Emscripten embind without
 * `-sDYNAMIC_EXECUTION=0`).
 *
 * `occt-import-js/dist/occt-import-js.js` uses `newFunc(Function, ...)` in two
 * Emscripten embind helpers (`craftInvokerFunction` and `__emval_get_method_caller`) to
 * synthesize small wrapper functions at runtime. Under OpenFinShaper's strict
 * Content-Security-Policy (`script-src 'self' ... 'wasm-unsafe-eval'`, intentionally
 * without `'unsafe-eval'`), browsers block `new Function(...)` and STEP/IGES import
 * fails in production.
 *
 * This pure transform replaces only those two functions with Emscripten's standard
 * pure-JS (`DYNAMIC_EXECUTION=0`) equivalents — zero `eval`, zero `new Function`, and no
 * weakening of CSP.
 */

const CRAFT_INVOKER_TARGET =
  'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);return createNamedFunction(humanName,invokerFn)}';

const CRAFT_INVOKER_REPLACEMENT =
  'var expectedArgCount=argCount-2;var invokerFn=function(...callArgs){' +
  'var destructors=needsDestructorStack?[]:null;' +
  'var invokerArgs=[cppTargetFunc];' +
  'var thisWired;' +
  'if(isClassMethodFunc){thisWired=argTypes[1]["toWireType"](destructors,this);invokerArgs.push(thisWired)}' +
  'var wired=new Array(expectedArgCount);' +
  'for(var i=0;i<expectedArgCount;++i){wired[i]=argTypes[i+2]["toWireType"](destructors,callArgs[i]);invokerArgs.push(wired[i])}' +
  'var rv=cppInvokerFunc(...invokerArgs);' +
  'if(needsDestructorStack){runDestructors(destructors)}' +
  'else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){' +
  'var p=i===1?thisWired:wired[i-2];' +
  'if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(p)}}}' +
  'if(returns){return argTypes[0]["fromWireType"](rv)}};' +
  'return createNamedFunction(humanName,invokerFn)}';

const EMVAL_CALLER_TARGET =
  'var __emval_get_method_caller=(argCount,argTypes,kind)=>{var types=emval_lookupTypes(argCount,argTypes);var retType=types.shift();argCount--;var functionBody=`return function (obj, func, destructorsRef, args) {\\n`;var offset=0;var argsList=[];if(kind===0){argsList.push("obj")}var params=["retType"];var args=[retType];for(var i=0;i<argCount;++i){argsList.push("arg"+i);params.push("argType"+i);args.push(types[i]);functionBody+=`  var arg${i} = argType${i}.readValueFromPointer(args${offset?"+"+offset:""});\\n`;offset+=types[i].argPackAdvance}var invoker=kind===1?"new func":"func.call";functionBody+=`  var rv = ${invoker}(${argsList.join(", ")});\\n`;if(!retType.isVoid){params.push("emval_returnValue");args.push(emval_returnValue);functionBody+="  return emval_returnValue(retType, destructorsRef, rv);\\n"}functionBody+="};\\n";params.push(functionBody);var invokerFunction=newFunc(Function,params)(...args);var functionName=`methodCaller<(${types.map(t=>t.name).join(", ")}) => ${retType.name}>`;return emval_addMethodCaller(createNamedFunction(functionName,invokerFunction))};';

const EMVAL_CALLER_REPLACEMENT =
  'var __emval_get_method_caller=(argCount,argTypes,kind)=>{' +
  'var types=emval_lookupTypes(argCount,argTypes);var retType=types.shift();argCount--;' +
  'var invokerFunction=function(obj,func,destructorsRef,args){' +
  'var offset=0;var callArgs=[];' +
  'for(var i=0;i<argCount;++i){callArgs.push(types[i].readValueFromPointer(args+offset));offset+=types[i].argPackAdvance}' +
  'var rv=kind===1?new func(...callArgs):kind===0?func.apply(obj,callArgs):func.call(...callArgs);' +
  'if(!retType.isVoid){return emval_returnValue(retType,destructorsRef,rv)}};' +
  'var functionName=`methodCaller<(${types.map(t=>t.name).join(", ")}) => ${retType.name}>`;' +
  'return emval_addMethodCaller(createNamedFunction(functionName,invokerFunction))};';

/**
 * Rewrite `occt-import-js.js` so embind never invokes `new Function(...)`.
 * Throws if an upstream package upgrade changes either target snippet so a silent CSP
 * regression can never slip into a build.
 */
export function patchOcctImportCsp(code: string): string {
  if (!code.includes(CRAFT_INVOKER_TARGET)) {
    throw new Error('occt-csp-patch: craftInvokerFunction target not found in occt-import-js.js');
  }
  if (!code.includes(EMVAL_CALLER_TARGET)) {
    throw new Error(
      'occt-csp-patch: __emval_get_method_caller target not found in occt-import-js.js',
    );
  }
  const patched = code
    .replace(CRAFT_INVOKER_TARGET, CRAFT_INVOKER_REPLACEMENT)
    .replace(EMVAL_CALLER_TARGET, EMVAL_CALLER_REPLACEMENT);
  if (/newFunc\s*\(\s*Function\b|new\s+Function\s*\(/.test(patched)) {
    throw new Error('occt-csp-patch: dynamic Function execution still present after patching');
  }
  return patched;
}

/** Vite plugin applying {@link patchOcctImportCsp} when bundling `occt-import-js`. */
export function occtCspPlugin() {
  return {
    name: 'occt-import-js-csp',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      if (!id.replace(/\\/g, '/').endsWith('occt-import-js/dist/occt-import-js.js')) return null;
      return { code: patchOcctImportCsp(code), map: null };
    },
  };
}
