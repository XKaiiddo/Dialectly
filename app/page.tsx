"use client";

import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type UpstreamType = "openai" | "anthropic" | "custom";
type ClientFormat = "openai" | "anthropic";

const DEFAULT_URL: Record<UpstreamType, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  custom: "https://your-api.example.com/chat",
};

export default function Home() {
  const [upstreamType, setUpstreamType] = useState<UpstreamType>("anthropic");
  const [upstreamUrl, setUpstreamUrl] = useState(DEFAULT_URL.anthropic);
  const [upstreamKey, setUpstreamKey] = useState("");
  const [model, setModel] = useState("");
  const [aliasName, setAliasName] = useState("anthropic/claude-5");
  const [backendModel, setBackendModel] = useState("deepseek/deepseek-v4.1-flash-1214-free");
  const [clientFormat, setClientFormat] = useState<ClientFormat>("openai");
  const [system, setSystem] = useState("You are a helpful assistant.");
  const [prompt, setPrompt] = useState("Say hello in one short line.");
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [stream, setStream] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(120000);
  const [retries, setRetries] = useState(1);
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    const saved = localStorage.getItem("dialectly-settings");
    if (saved) {
      try {
        const s = JSON.parse(saved);
        if (s.upstreamType) setUpstreamType(s.upstreamType);
        if (s.upstreamUrl) setUpstreamUrl(s.upstreamUrl);
        if (s.model) setModel(s.model);
      } catch {}
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("dialectly-settings", JSON.stringify({ upstreamType, upstreamUrl, model }));
  }, [upstreamType, upstreamUrl, model]);

  const endpoint = clientFormat === "openai" ? "/api/v1/chat/completions" : "/api/v1/messages";

  async function testRoute() {
    setBusy(true);
    setOutput("");
    const body =
      clientFormat === "openai"
        ? { model: aliasName || model || "default", messages: [{ role: "system", content: system }, { role: "user", content: prompt }], temperature, max_tokens: maxTokens, stream }
        : { model: aliasName || model || "default", system, messages: [{ role: "user", content: prompt }], temperature, max_tokens: maxTokens, stream };
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-router-upstream-type": upstreamType,
          "x-router-upstream-url": upstreamUrl,
          ...(upstreamKey ? { "x-router-upstream-key": upstreamKey } : {}),
          ...(model ? { "x-router-model": model } : {}),
          ...(aliasName && backendModel ? { "x-router-model-map": JSON.stringify({ [aliasName]: backendModel }) } : {}),
          "x-router-timeout-ms": String(timeoutMs),
          "x-router-retries": String(retries),
        },
        body: JSON.stringify(body),
      });
      if (stream && res.body) {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let text = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += dec.decode(value, { stream: true });
          setOutput(text);
        }
      } else {
        const data = await res.json().catch(() => ({}));
        setOutput(JSON.stringify(data, null, 2));
      }
    } catch (e) {
      setOutput(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  const curlExample = `curl ${origin}${endpoint} \\
  -H "content-type: application/json" \\
  -H "x-router-upstream-type: ${upstreamType}" \\
  -H "x-router-upstream-url: ${upstreamUrl}" \\
  -H "x-router-upstream-key: YOUR_KEY" \\
  -d '${JSON.stringify(clientFormat === "openai" ? { model: model || "default", messages: [{ role: "user", content: "Hello" }] } : { model: model || "default", max_tokens: 1024, messages: [{ role: "user", content: "Hello" }] })}'`;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold">Dialectly</h1>
        <Badge>OpenAI ⇄ Anthropic ⇄ Custom</Badge>
        <Badge variant="secondary">Agent-ready</Badge>
      </div>
      <p className="text-muted-foreground">
        One router for every format. Your agent or app speaks OpenAI or Anthropic —
        Dialectly converts it to whatever your upstream API speaks, and converts
        the reply back. Streaming, tools, system prompts and usage included.
      </p>
      <Alert>
        <AlertTitle>How routing works</AlertTitle>
        <AlertDescription>
          Point any OpenAI SDK at <b>{origin}/api/v1</b> or any Anthropic SDK at{" "}
          <b>{origin}/api</b>, then set the upstream with headers below — or once
          via server env vars. No code change in your agent.
        </AlertDescription>
      </Alert>
      <Tabs defaultValue="playground">
        <TabsList>
          <TabsTrigger value="playground">Playground</TabsTrigger>
          <TabsTrigger value="endpoints">Endpoints</TabsTrigger>
          <TabsTrigger value="settings">Advanced Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="playground" className="flex flex-col gap-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Upstream API</CardTitle>
                <CardDescription>The real API behind the router.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label>Upstream type</Label>
                  <Select value={upstreamType} onValueChange={(v) => { const t = v as UpstreamType; setUpstreamType(t); setUpstreamUrl(DEFAULT_URL[t]); }}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="openai">OpenAI-compatible</SelectItem>
                      <SelectItem value="anthropic">Anthropic-compatible</SelectItem>
                      <SelectItem value="custom">Custom JSON API</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Upstream URL</Label>
                  <Input value={upstreamUrl} onChange={(e) => setUpstreamUrl(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Upstream API key</Label>
                  <Input type="password" placeholder="sk-… (never saved)" value={upstreamKey} onChange={(e) => setUpstreamKey(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Force model (optional)</Label>
                  <Input placeholder="e.g. claude-sonnet-4-5 / gpt-4o-mini" value={model} onChange={(e) => setModel(e.target.value)} />
                </div>
                <Separator />
                <div className="flex flex-col gap-2">
                  <Label>Model alias — name your agent calls</Label>
                  <Input placeholder="anthropic/claude-5" value={aliasName} onChange={(e) => setAliasName(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Real backend model</Label>
                  <Input placeholder="deepseek/deepseek-v4.1-flash-1214-free" value={backendModel} onChange={(e) => setBackendModel(e.target.value)} />
                </div>
                <p className="text-sm text-muted-foreground">
                  Your agent calls <b>{aliasName || "alias"}</b>, the backend receives{" "}
                  <b>{backendModel || "backend model"}</b>, and the reply comes back
                  labelled <b>{aliasName || "alias"}</b>.
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Client format</CardTitle>
                <CardDescription>What your app or agent speaks.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label>Speak as</Label>
                  <Select value={clientFormat} onValueChange={(v) => setClientFormat(v as ClientFormat)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="openai">OpenAI — POST /api/v1/chat/completions</SelectItem>
                      <SelectItem value="anthropic">Anthropic — POST /api/v1/messages</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label>System prompt</Label>
                  <Textarea value={system} onChange={(e) => setSystem(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Message</Label>
                  <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Streaming (SSE)</Label>
                  <Switch checked={stream} onCheckedChange={setStream} />
                </div>
                <Button onClick={testRoute} disabled={busy}>{busy ? "Routing…" : "▶ Test Route"}</Button>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Response</CardTitle>
              <CardDescription>Exactly what your client receives back.</CardDescription>
            </CardHeader>
            <CardContent>
              <Textarea readOnly rows={12} value={output} placeholder="Response will appear here…" />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="endpoints">
          <Card>
            <CardHeader>
              <CardTitle>Endpoints</CardTitle>
              <CardDescription>Use in any agent, SDK, or app.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Method</TableHead><TableHead>Path</TableHead><TableHead>Format</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow><TableCell>POST</TableCell><TableCell>/api/v1/chat/completions</TableCell><TableCell>OpenAI</TableCell></TableRow>
                  <TableRow><TableCell>POST</TableCell><TableCell>/api/v1/messages</TableCell><TableCell>Anthropic</TableCell></TableRow>
                  <TableRow><TableCell>GET</TableCell><TableCell>/api/v1/models</TableCell><TableCell>OpenAI</TableCell></TableRow>
                  <TableRow><TableCell>GET</TableCell><TableCell>/api/health</TableCell><TableCell>—</TableCell></TableRow>
                </TableBody>
              </Table>
              <Separator />
              <Label>curl example (current settings)</Label>
              <Textarea readOnly rows={8} value={curlExample} />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="settings">
          <Card>
            <CardHeader>
              <CardTitle>Advanced Settings</CardTitle>
              <CardDescription>Sent as router headers on every test request.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <Label>Temperature: {temperature.toFixed(2)}</Label>
                <Slider min={0} max={2} step={0.05} value={[temperature]} onValueChange={(v) => setTemperature(Array.isArray(v) ? v[0] : v)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Max tokens: {maxTokens}</Label>
                <Slider min={64} max={16384} step={64} value={[maxTokens]} onValueChange={(v) => setMaxTokens(Array.isArray(v) ? v[0] : v)} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label>Timeout (ms)</Label>
                  <Input type="number" value={timeoutMs} onChange={(e) => setTimeoutMs(Number(e.target.value))} />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Retries on 5xx</Label>
                  <Input type="number" value={retries} onChange={(e) => setRetries(Number(e.target.value))} />
                </div>
              </div>
              <Alert>
                <AlertTitle>Server-side defaults</AlertTitle>
                <AlertDescription>
                  Set ROUTER_UPSTREAM_TYPE, ROUTER_UPSTREAM_URL, ROUTER_UPSTREAM_KEY
                  and ROUTER_UPSTREAM_MODEL in your deployment env, and clients need
                  no router headers at all — they just use the endpoint like the
                  real OpenAI or Anthropic API.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </main>
  );
}
