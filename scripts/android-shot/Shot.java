import com.android.ide.common.rendering.api.*;
import com.android.ide.common.resources.*;
import com.android.ide.common.resources.configuration.*;
import com.android.resources.*;
import com.android.utils.*;
import java.io.*; import java.lang.reflect.*; import java.nio.file.*; import java.util.*; import java.util.jar.*;
import org.kxml2.io.KXmlParser; import org.xmlpull.v1.*;

public class Shot {
  static class P extends KXmlParser implements ILayoutPullParser {
    public Object getViewCookie(){return null;} public ResourceNamespace getLayoutNamespace(){return ResourceNamespace.RES_AUTO;}
  }
  static P parse(InputStream in) throws Exception { P p=new P(); p.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES,true); p.setInput(in,"UTF-8"); return p; }
  static Map<Integer,ResourceReference> ids=new HashMap<>(); static Map<ResourceReference,Integer> back=new HashMap<>(); static int next=0x7f990000; static long t=0; // one clock for all pictures: animations of a later one must not see time go back

  static List<ResourceMergerItem> load(File dir, ResourceNamespace ns, ILogger log) throws Exception {
    ResourceSet s=new ResourceSet("s",ns,null,false,null); s.setCheckDuplicates(false); s.setTrackSourcePositions(false); s.addSource(dir); s.loadFromFiles(log);
    List<ResourceMergerItem> out=new ArrayList<>(s.getDataMap().values()); return out;
  }
  static Map<ResourceType,ResourceValueMap> pick(List<ResourceMergerItem> items, FolderConfiguration cfg) {
    Map<ResourceType,Map<String,List<ResourceMergerItem>>> g=new EnumMap<>(ResourceType.class);
    for (ResourceMergerItem i:items) g.computeIfAbsent(i.getType(),k->new HashMap<>()).computeIfAbsent(i.getName(),k->new ArrayList<>()).add(i);
    Map<ResourceType,ResourceValueMap> out=new EnumMap<>(ResourceType.class);
    for (var e:g.entrySet()) { ResourceValueMap m=ResourceValueMap.create(); for (var n:e.getValue().entrySet()) {
      Configurable c=cfg.findMatchingConfigurable(n.getValue()); if(c==null) continue; ResourceValue v=((ResourceMergerItem)c).getResourceValue(); if(v!=null) m.put(v); } out.put(e.getKey(),m); }
    return out;
  }
  public static void main(String[] a) throws Exception {
    String data=a[0], plat=a[1], rjar=a[2], outDir=a[3]; String[] res=a[4].split(";");
    ILogger log=new StdLogger(StdLogger.Level.ERROR);
    List<ResourceMergerItem> fw=load(new File(plat,"data/res"),ResourceNamespace.ANDROID,log);
    List<ResourceMergerItem> app=new ArrayList<>(); for(String r:res) if(new File(r).isDirectory()) app.addAll(load(new File(r),ResourceNamespace.RES_AUTO,log));
    System.out.println("resources "+fw.size()+" "+app.size());
    try(JarFile j=new JarFile(rjar)){ for(var e:Collections.list(j.entries())){ String n=e.getName(); int k=n.indexOf("/R$"); if(k<0||!n.endsWith(".class"))continue; String t=n.substring(k+3,n.length()-6); ResourceType rt=ResourceType.fromClassName(t); if(rt==null||t.equals("styleable"))continue;
      for(Field f:Class.forName(n.substring(0,n.length()-6).replace('/','.')).getDeclaredFields()) if(f.getType()==int.class){ f.setAccessible(true); int v=f.getInt(null); if(v!=0) ids.put(v,new ResourceReference(ResourceNamespace.RES_AUTO,rt,f.getName())); } } }
    ids.forEach((k,v)->back.put(v,k));
    ILayoutLog ll=new ILayoutLog(){ public void error(String t,String m,Object c,Object d){System.out.println("E "+t+" "+m);} public void error(String t,String m,Throwable x,Object c,Object d){System.out.println("E "+t+" "+m); if(x!=null)x.printStackTrace(System.out);} public void warning(String t,String m,Object c,Object d){System.out.println("W "+t+" "+m);} };
    Map<String,String> props=new HashMap<>(); for(String l:Files.readAllLines(Path.of(plat,"build.prop"))){int k=l.indexOf('='); if(k>0&&!l.startsWith("#"))props.put(l.substring(0,k),l.substring(k+1));}
    Map<String,Map<String,Integer>> enums=new HashMap<>(); for(ResourceMergerItem i:fw) if(i.getType()==ResourceType.ATTR && i.getResourceValue() instanceof AttrResourceValue v && v.getAttributeValues()!=null){ Map<String,Integer> m=new HashMap<>(); v.getAttributeValues().forEach((x,y)->{if(y!=null)m.put(x,y);}); if(!m.isEmpty()) enums.merge(i.getName(),m,(o,n)->{o.putAll(n);return o;}); }
    com.android.layoutlib.bridge.Bridge b=new com.android.layoutlib.bridge.Bridge();
    System.out.println("init "+b.init(props,new File(data,"fonts"),new File(data,"win/lib64").getAbsolutePath(),new File(data,"icu/icudt75l.dat").getAbsolutePath(),new String[]{new File(data,"keyboards/Generic.kcm").getAbsolutePath()},enums,ll));
    LayoutlibCallback cb=new LayoutlibCallback(){
      public Object loadView(String n,Class[] s,Object[] v) throws Exception { Constructor<?> c=Class.forName(n).getDeclaredConstructor(s); c.setAccessible(true); try { return c.newInstance(v);} catch(InvocationTargetException e){ e.getCause().printStackTrace(System.out); throw e; } }
      public Class<?> findClass(String n) throws ClassNotFoundException { return Class.forName(n); }
      public ResourceReference resolveResourceId(int i){return ids.get(i);}
      public int getOrGenerateResourceId(ResourceReference r){ return back.computeIfAbsent(r,k->{ids.put(next,k); return next++;}); }
      public ILayoutPullParser getParser(ResourceValue v){ try{ return parse(new FileInputStream(v.getValue())); }catch(Exception e){return null;} }
      public AdapterBinding getAdapterBinding(Object o,Map<String,String> m){return null;}
      public ActionBarCallback getActionBarCallback(){return new ActionBarCallback();}
      public String getResourcePackage(){return "com.dalilacom.app";} public String getApplicationId(){return "com.dalilacom.app";}
      public XmlPullParser createXmlParserForPsiFile(String f){return createXmlParserForFile(f);}
      public XmlPullParser createXmlParserForFile(String f){ try{ return parse(new ByteArrayInputStream(Files.readAllBytes(Path.of(f)))); }catch(Exception e){ return null; } }
      public XmlPullParser createXmlParser(){ return new KXmlParser(); }
    };
    for(int i=5;i<a.length;i++){ // name,lang,w,h,dpi
      String[] s=a[i].split(","); String lang=s[1]; int w=Integer.parseInt(s[2]), h=Integer.parseInt(s[3]); Density d=Density.getEnum(Integer.parseInt(s[4])); if(d==null) d=Density.create(Integer.parseInt(s[4]));
      FolderConfiguration cfg=FolderConfiguration.createDefault(); cfg.setLocaleQualifier(new LocaleQualifier(lang)); cfg.setVersionQualifier(new VersionQualifier(35)); cfg.setDensityQualifier(new DensityQualifier(d)); cfg.setNightModeQualifier(new NightModeQualifier(NightMode.NOTNIGHT)); cfg.setLayoutDirectionQualifier(new LayoutDirectionQualifier(LayoutDirection.LTR)); cfg.setUiModeQualifier(new UiModeQualifier(UiMode.NORMAL));
      ResourceResolver rr=ResourceResolver.create(Map.of(ResourceNamespace.ANDROID,pick(fw,cfg),ResourceNamespace.RES_AUTO,pick(app,cfg)),new ResourceReference(ResourceNamespace.ANDROID,ResourceType.STYLE,"Theme.Material.Light.NoActionBar"));
      String xml="<androidx.compose.ui.tooling.ComposeViewAdapter xmlns:android=\"http://schemas.android.com/apk/res/android\" xmlns:tools=\"http://schemas.android.com/tools\" android:layout_width=\"match_parent\" android:layout_height=\"match_parent\" tools:composableName=\"com.dalilacom.app.ui.ShotsKt."+s[0]+"\"/>";
      HardwareConfig hw=new HardwareConfig(w,h,d,d.getDpiValue(),d.getDpiValue(),ScreenSize.NORMAL,w>h?ScreenOrientation.LANDSCAPE:ScreenOrientation.PORTRAIT,ScreenRound.NOTROUND,false);
      SessionParams sp=new SessionParams(parse(new ByteArrayInputStream(xml.getBytes("UTF-8"))),SessionParams.RenderingMode.NORMAL,"k"+i,hw,rr,cb,26,35,ll);
      sp.setLocale(lang); sp.setForceNoDecor(); sp.setRtlSupport(true); sp.setAssetRepository(new AssetRepository(){ public boolean isSupported(){return true;} public InputStream openNonAsset(int c,String p,int m) throws IOException {return new FileInputStream(p);} public InputStream openAsset(String p,int m) throws IOException {throw new FileNotFoundException(p);} public boolean isFileResource(String p){return new File(p).isFile();}}); sp.setTimeout(60000);
      com.android.layoutlib.bridge.Bridge.prepareThread();
      try { RenderSession r=b.createSession(sp); System.out.println(r.getResult().getStatus()+" "+r.getResult().getErrorMessage()); if(r.getResult().getException()!=null) r.getResult().getException().printStackTrace(System.out);
        for(int f=0;f<130;f++){ r.setSystemTimeNanos(t); r.setSystemBootTimeNanos(t); r.setElapsedFrameTimeNanos(t); r.executeCallbacks(t); if(f%10==9) r.render(60000,true); t+=16_000_000L; }
        Result x=r.render(60000,true); System.out.println(x.getStatus()+" "+x.getErrorMessage());
        File o=new File(outDir,s[0]+"-"+lang+"-"+w+".png"); javax.imageio.ImageIO.write(r.getImage(),"png",o); System.out.println(o); r.dispose();
      } finally { com.android.layoutlib.bridge.Bridge.cleanupThread(); }
    }
    System.exit(0);
  }
}
