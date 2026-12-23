      float stroke(vec2 p, vec2 a, vec2 b) {
        vec2 v=b-a;
        return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
      }
      vec3 seal(vec2 p,bool cleared) {
        vec3 rim=vec3(.03,.011,.015), brass=vec3(1.,.53,.103), paper=vec3(1.,.91,.66);
        vec2 q=abs(p);
        float edge=q.x+q.y;
        if(edge>1.) discard;
        if(edge>.94) return rim;
        if(edge>.84 || (min(q.x,q.y)<.042 && abs(max(q.x,q.y)-.645)<.042)) return brass;
        vec3 lacquer=cleared?vec3(.004,.215,.14):vec3(.92,.019,.007);
        if(edge>.75) return lacquer*.55;
        float feather=clamp(fwidth(p.y)*.6,.005,.04);
        if(cleared) {
          float line=min(stroke(p,vec2(-.39,.01),vec2(-.13,-.25)),stroke(p,vec2(-.13,-.25),vec2(.39,.27)));
          return mix(paper,lacquer,smoothstep(.071-feather,.071+feather,line));
        }
        float loop=abs(length(vec2(p.x,max(0.,p.y-.12)))-.205)-.05;
        float body=max(q.x-.30,abs(p.y+.073)-.21);
        float key=min(length(p+vec2(0.,.018))-.07,max(q.x-.036,abs(p.y+.12)-.075));
        vec3 face=mix(paper,lacquer,smoothstep(-feather,feather,min(body,max(loop,-p.y))));
        return mix(rim,face,smoothstep(-feather,feather,key));
      }
